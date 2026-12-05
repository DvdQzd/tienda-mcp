# 1.5 Configuración que no se rompe

> Módulo 1 · Cuándo usar IA en un backend · 10 min · código: rama `modulo-01`

**Objetivo:** validar las variables de entorno con Zod al arrancar, para que una configuración mala no deje levantar la app.

## Antes de grabar
- Rama `modulo-01` con `npm install` hecho. Sin `.env` al empezar (si existe, bórralo o renómbralo).
- Nada exportado en la terminal: `AI_PROVIDER`, `AI_MODEL` ni API keys (`env | grep -E 'AI_|API_KEY'` no debe mostrar nada).
- Abiertos: `src/config/env.ts`, `src/app.module.ts`, `src/main.ts` y `.env.example`.

## En pantalla
1. El problema. Mostrar cómo leía el puerto `main.ts` en la rama `inicio`:
   ```bash
   git diff inicio..modulo-01 -- src/main.ts
   ```
   Antes: `Number(process.env.PORT ?? 3000)`. Si la variable viene mal, nadie avisa; y una API key que falta se descubriría recién con la primera pregunta al asistente.
2. `src/config/env.ts`, de arriba abajo:
   - `PORT`: `z.coerce.number()` convierte el texto del entorno a número; por defecto 3000.
   - `AI_PROVIDER`: `mock | anthropic | openai | google`, por defecto `mock`.
   - `AI_MODEL` y las tres API keys son opcionales en el schema…
   - …pero el `superRefine` las exige cuando el proveedor no es `mock`: el modelo y la key que corresponde según `API_KEY_POR_PROVEEDOR`.
   - `validarEnv`: primero descarta las variables vacías (`VARIABLE=` en el `.env` cuenta como no definida, así se usa el valor por defecto); después `safeParse`, arma una línea por problema y lanza `Configuración inválida:`.
3. `src/app.module.ts`: `ConfigModule.forRoot({ isGlobal: true, validate: validarEnv })`. Lee el `.env`, lo valida y deja `ConfigService` disponible en toda la app.
4. `src/main.ts`: `app.get<ConfigService<Env, true>>(ConfigService)` y `config.get('PORT', { infer: true })`. Pasar el mouse sobre la variable: TypeScript sabe que es `number`.
5. `.env.example` (se sube al repo, sin valores) y `.gitignore` (incluye `.env`). Crear el `.env`:
   ```bash
   cp .env.example .env
   ```
6. Demo en vivo:
   ```bash
   AI_PROVIDER=anthropic npm run start:dev
   ```
   Entre las líneas del error de Nest debe aparecer:
   ```
   Configuración inválida:
     - AI_MODEL: Con AI_PROVIDER=anthropic tienes que definir AI_MODEL
     - ANTHROPIC_API_KEY: Con AI_PROVIDER=anthropic tienes que definir ANTHROPIC_API_KEY
   ```
   La app no levanta. En modo watch Nest queda esperando cambios: cortar con Ctrl+C.
   - Funciona aunque el `.env` diga `AI_PROVIDER=mock`, porque una variable de la terminal le gana al `.env`.
   - En Windows (PowerShell) la sintaxis `VAR=valor comando` no existe: haz la demo cambiando `AI_PROVIDER=anthropic` en el `.env` y vuelve a dejarlo en `mock` después.
7. Sin la variable: `npm run start:dev` → la última línea dice `IA:       mock`.

## Decir sí o sí
- **Fallar al arrancar** es mejor que un 500 en la primera pregunta de un cliente: si falta algo, la app no levanta y el error dice exactamente qué falta.
- El mismo Zod que valida la configuración valida las tools (ya lo vimos en `productos.mcp.ts`) y, desde el módulo 2, los bodies de los endpoints.
- Una variable vacía en el `.env` (`AI_PROVIDER=`) cuenta como no definida: se usa su valor por defecto. Por eso `AI_MODEL=` o una API key vacía cuentan como faltantes: tal como viene `.env.example`, con un proveedor real la app no levanta hasta que las completes.
- Por defecto el proveedor es `mock`, así que el proyecto corre sin API key.
- La API key va en el `.env`, que está en `.gitignore`. Nunca en el código ni en el repo.
- Con `ConfigService<Env, true>` y `infer: true` las variables quedan tipadas y validadas, en vez de leer `process.env` suelto en cada archivo.

## Cierre
- `npm run build` termina sin errores y `npm run start:dev` muestra `IA:       mock`.
- Puente: «La app ya sabe qué proveedor quieres. En el módulo 2 la hacemos crear el modelo según `AI_PROVIDER`, detrás de un solo service».

## A fondo

### Cuándo corre la validación

`ConfigModule.forRoot({ ... })` se ejecuta apenas se evalúa el decorador `@Module` de `AppModule`, es decir, cuando `main.ts` importa `app.module`. En `@nestjs/config` 12, `forRoot` es asíncrono y hace esto:

1. Lee el `.env` de la carpeta actual con `dotenv.parse`. `VARIABLE=` queda como texto vacío `''`.
2. Mezcla ese resultado con `process.env`, en este orden: `{ ...envFile, ...process.env }`. Por eso una variable de la terminal le gana al `.env`.
3. Llama a `validarEnv` con esa mezcla. Incluye todo `process.env`: `PATH`, `HOME` y cualquier otra variable de tu sistema.
4. Guarda lo que devuelve `validarEnv` para que `ConfigService` lo sirva, y copia a `process.env` los valores que no existían ahí (por ejemplo `PORT=3000` si no lo definiste).

Si `validarEnv` lanza un error, `NestFactory.create` lo recibe, Nest lo imprime con `ERROR [ExceptionHandler]` y el proceso termina con código 1. Ningún módulo llega a crearse.

### `validarEnv`, línea a línea

```ts
const sinVacias = Object.fromEntries(Object.entries(config).filter(([, v]) => v !== ''));
const resultado = envSchema.safeParse(sinVacias);
```

**Por qué filtrar las vacías.** Sin el filtro, `.env.example` copiado tal cual rompería todo. `z.coerce.number()` convierte `''` en `0`, y `PORT=` daría `PORT: Too small: expected number to be >0`. `AI_PROVIDER=` daría `Invalid option: expected one of "mock"|"anthropic"|"openai"|"google"`. Con el filtro, una variable vacía es igual a no definida y se usa el `default`.

**`safeParse` en vez de `parse`.** `parse` lanza un `ZodError` con un mensaje genérico. `safeParse` devuelve `{ success, data }` o `{ success, error }`, y así `validarEnv` arma su propio mensaje: una línea por `issue`, con `issue.path` y `issue.message`.

**Las variables que sobran.** `z.object` descarta por defecto las claves que no declara. `PATH` y compañía no aparecen en `resultado.data`.

### Qué hace cada pieza del schema

- `z.coerce.number()` aplica `Number(valor)` antes de validar. Las variables de entorno siempre son texto, así que sin `coerce` `PORT=8080` fallaría por ser string. Después, `.int().positive()` revisa el número:
  - `PORT=abc` → `PORT: Invalid input: expected number, received NaN`
  - `PORT=3000.5` → `PORT: Invalid input: expected int, received number`
  - `PORT=0` → `PORT: Too small: expected number to be >0`
- `.default(3000)` actúa cuando el valor es `undefined`, antes de convertir.
- `z.enum([...])` solo acepta esos cuatro textos exactos. `AI_PROVIDER=claude` falla.
- `superRefine` recibe el objeto ya validado y agrega errores con `ctx.addIssue`. Sirve para reglas entre campos, como "si el proveedor no es `mock`, falta la key que le corresponde". `API_KEY_POR_PROVEEDOR` mapea el proveedor al nombre de su variable.

Un detalle de Zod 4: si alguna validación básica falla, el `superRefine` no corre. Con `AI_PROVIDER=anthropic PORT=abc` solo ves el error de `PORT`. Lo corriges, reinicias y recién ahí aparecen `AI_MODEL` y `ANTHROPIC_API_KEY`.

### El truco final: devolver todas las claves

```ts
const todas = Object.fromEntries(Object.keys(envSchema.shape).map((clave) => [clave, undefined]));
return { ...todas, ...resultado.data } as Env;
```

`ConfigService.get('AI_MODEL')` busca primero en lo que devolvió `validarEnv`. Si la clave está ahí, aunque valga `undefined`, responde eso. Si no está, cae a `process.env`.

Zod omite las claves opcionales que no recibió. Imagina `AI_MODEL=` exportada en la terminal o en un `docker compose`. El filtro la sacó, Zod no la devuelve, y `get('AI_MODEL')` iría a `process.env` y respondería `''`. Con `todas`, la clave existe con `undefined` y la consulta se detiene ahí. Lo comprobé con un script aparte que replica `validarEnv`: sin `todas` da `''`, con `todas` da `undefined`.

### Tipos: `ConfigService<Env, true>` e `infer: true`

`Env` es `z.infer<typeof envSchema>`, el tipo de **salida** del schema: `PORT` es `number` y `AI_PROVIDER` es la unión de los cuatro textos, sin `undefined` gracias al `default`.

- El primer parámetro, `Env`, le dice a `ConfigService` qué claves existen. `get('PROT')` no compila.
- El segundo, `true`, significa "ya validé". Sin él, `get` agrega `| undefined` a todo.
- `{ infer: true }` hace que el tipo de retorno salga de `Env`. Por eso `config.get('PORT', { infer: true })` es `number`, y `config.get('AI_MODEL', { infer: true })` sigue siendo `string | undefined`, porque es opcional.

### La alternativa: `validationSchema`

`@nestjs/config` 12 acepta `validationSchema` con cualquier Standard Schema, y un schema de Zod 4 lo es. Podrías pasar `envSchema` directo, sin escribir `validarEnv`. El costo: el mensaje pasa a ser `Config validation error: ...` con el formato de la librería, y pierdes el filtro de vacías y el truco de `todas`. Con una función `validate` controlas las tres cosas.

### Los nombres de las API keys no son inventados

`ANTHROPIC_API_KEY`, `OPENAI_API_KEY` y `GOOGLE_GENERATIVE_AI_API_KEY` son las variables que cada proveedor del AI SDK lee por defecto. En el módulo 2, `crearModelo` de todos modos pasa la key explícita desde `ConfigService`, así que la única fuente es la configuración validada.

### Errores típicos

- **La demo no falla aunque escribiste `AI_PROVIDER=anthropic` en el `.env`**: tienes `AI_PROVIDER=mock` exportada en la terminal, y la terminal gana. Revisa con `env | grep AI_`.
- **Cambias el `.env` y nada pasa**: el modo watch de Nest reinicia cuando cambia código en `src/`, no el `.env`. Corta con Ctrl+C y vuelve a correr `npm run start:dev`.
- **El `.env` está, pero no se lee**: `forRoot` lo busca en la carpeta desde donde corres el comando (`process.cwd()`). Córrelo desde la raíz del proyecto.
- **Subiste el `.env` por error**: `.gitignore` evita que se agregue, pero no saca lo que ya está versionado. Si una key llegó al repo, revócala en el panel del proveedor y crea otra.

### Para leer más

- https://docs.nestjs.com/techniques/configuration
- https://zod.dev/api
