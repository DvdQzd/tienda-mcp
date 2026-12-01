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
