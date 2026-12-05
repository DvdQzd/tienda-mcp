# 2.2 El proveedor se elige en el .env

> Módulo 2 · Una capa de LLM inyectable · 8 min · código: rama `modulo-02`

**Objetivo:** crear el modelo según `AI_PROVIDER` y dejarlo inyectable con el token `LLM_MODEL`.

## Antes de grabar
- Estado de partida: fin de la lección 2.1 (`src/llm/modelo-mock.ts` creado).
- Sin Docker. `.env` sin proveedor real (`AI_PROVIDER=mock` o sin `.env`).
- Archivos abiertos: `src/config/env.ts` y `src/app.module.ts`.

## En pantalla
1. Crear `src/llm/llm.constants.ts`:

```typescript
// Token de inyección del modelo. Quien lo inyecta no sabe qué proveedor hay detrás.
export const LLM_MODEL = Symbol('LLM_MODEL');
```

2. Crear `src/llm/llm.module.ts` con la función `crearModelo`:

```typescript
export function crearModelo(config: ConfigService<Env, true>): LanguageModel {
  const proveedor = config.get('AI_PROVIDER', { infer: true });
  const modelo = config.get('AI_MODEL', { infer: true }) as string;

  switch (proveedor) {
    case 'anthropic':
      return createAnthropic({ apiKey: config.get('ANTHROPIC_API_KEY', { infer: true }) })(modelo);
    case 'openai':
      return createOpenAI({ apiKey: config.get('OPENAI_API_KEY', { infer: true }) })(modelo);
    case 'google':
      return createGoogleGenerativeAI({
        apiKey: config.get('GOOGLE_GENERATIVE_AI_API_KEY', { infer: true }),
      })(modelo);
    case 'mock':
      return crearModeloMock();
  }
}
```

3. En el mismo archivo, el módulo con un solo provider (en la 2.3 le sumamos `LlmService`):

```typescript
@Module({
  providers: [{ provide: LLM_MODEL, inject: [ConfigService], useFactory: crearModelo }],
})
export class LlmModule {}
```

4. Agregar `LlmModule` a los `imports` de `src/app.module.ts`, después de `ConfigModule.forRoot(...)`.
5. Terminal: `npm run start:dev`. En la consola: `IA:       mock`.
6. Cortar y levantar con datos de mentira: `AI_PROVIDER=anthropic AI_MODEL=claude-haiku-5-5 ANTHROPIC_API_KEY=sk-falsa npm run start:dev`. Levanta igual y muestra `IA:       anthropic`.

## Decir sí o sí
- `LLM_MODEL` es un token de inyección: quien lo usa recibe un `LanguageModel` y no sabe qué proveedor hay detrás.
- La API key se pasa desde `ConfigService`, que ya está validado por `env.ts`. No se lee suelta de `process.env`.
- El `as string` es seguro: con un proveedor real, `env.ts` no deja arrancar la app si falta `AI_MODEL` (lo vimos en la 1.5).
- El `switch` cubre todos los valores de `AI_PROVIDER`: si mañana se agrega un proveedor al enum y se olvida su `case`, TypeScript no compila.
- Crear el modelo no llama a la API. Por eso la app levanta con una key falsa: la key se prueba recién en la primera pregunta (lo vemos en la 2.6).

## Cierre
- `npm run start:dev` levanta sin errores y muestra el proveedor elegido.
- "Ya tenemos el modelo inyectable, pero nadie debería usarlo directo. En la próxima lección le ponemos una sola puerta: `LlmService`."

## A fondo

### Providers y tokens: el contenedor de Nest
Cada módulo de Nest tiene un contenedor: un mapa de token a provider. Un token es la llave con que se pide algo. Puede ser una clase (`LlmService`), un string o un symbol. Un provider es la receta para crear el valor de esa llave:

- `useClass` (o la clase sola, como `LlmService` en `providers`): Nest hace `new` y le inyecta lo que pide su constructor.
- `useValue`: un valor ya hecho (lo usan los tests de la 2.7).
- `useFactory`: una función que devuelve el valor. Es nuestro caso.

`Symbol('LLM_MODEL')` crea un valor único. Dos symbols con la misma descripción son distintos, así que nadie puede chocar con este token por accidente. Un string `'LLM_MODEL'` también funcionaría, pero cualquiera que escriba el mismo string apunta al mismo provider.

### Por qué hace falta un token y no basta el tipo
Nest inyecta por constructor leyendo metadata. Con `emitDecoratorMetadata: true` (está en `tsconfig.json`), TypeScript guarda en `design:paramtypes` la clase de cada parámetro de un constructor decorado. Las clases existen en runtime, así que `constructor(private readonly llm: LlmService)` funciona solo.

`LanguageModel` no es una clase. Es un tipo unión (`string | LanguageModelV4 | ...`) que se borra al compilar; en la metadata queda como `Object`. Nest no tiene cómo saber qué inyectar. Por eso `LlmService` (lección 2.3) pide el modelo con `@Inject(LLM_MODEL)`: el decorador guarda el token en otra metadata (`self:paramtypes`) que le gana a la del tipo.

### Qué hace Nest al arrancar
1. `NestFactory.create(AppModule)` recorre los `@Module` desde `AppModule`: `imports`, `providers`, `controllers`, `exports`.
2. `ConfigModule.forRoot(...)` es asíncrono: lee el `.env`, llama a `validarEnv` y entrega un módulo dinámico. Nest lo espera antes de seguir.
3. Con el grafo completo, Nest crea las instancias en orden de dependencias. Para `LLM_MODEL` resuelve primero `ConfigService` (global, por `isGlobal: true`), después llama `crearModelo(config)` y guarda lo que devuelve.
4. Por defecto los providers son singleton: `crearModelo` corre una sola vez por app, no una vez por request.

Que `LlmModule` vaya después de `ConfigModule.forRoot(...)` en `imports` ordena la lectura, pero no es lo que lo hace funcionar. Nest arma el grafo completo antes de instanciar.

`inject: [ConfigService]` dice qué pasarle a la factory, en orden: el primer elemento llega como primer argumento. Una factory también puede ser `async`: Nest espera la promesa antes de seguir.

### Qué hace crearModelo por dentro
`createAnthropic({ apiKey })` crea un provider: una función que, llamada con el id del modelo, devuelve un `LanguageModelV4`. Eso es `createAnthropic(...)(modelo)`. En `@ai-sdk/anthropic` 4.0.112:

- La URL base es `https://api.anthropic.com/v1` y cada pregunta es un `POST /messages`.
- Los headers se arman con una función que se llama en cada request: `x-api-key` y `anthropic-version: 2023-06-01`.

Por eso crear el modelo no toca la red, y la app levanta con `sk-falsa`. La key se usa recién cuando sale la primera request. Si `apiKey` llegara `undefined`, el provider buscaría `ANTHROPIC_API_KEY` en `process.env`, y si tampoco está lanzaría `LoadAPIKeyError` en esa primera pregunta. `env.ts` evita ese caso al arrancar.

Los otros dos, según su código instalado:

- `createOpenAI(...)(modelo)` usa la Responses API de OpenAI: `POST https://api.openai.com/v1/responses`.
- `createGoogleGenerativeAI(...)(modelo)` llama a `:generateContent` (o `:streamGenerateContent?alt=sse` en streaming) con el header `x-goog-api-key`. En la versión instalada (4.0.129), `createGoogleGenerativeAI` es un alias de `createGoogle`, que es el nombre que usa ahora la documentación.

El mock no tiene red: `crearModeloMock()` devuelve el objeto de la 2.1.

### El switch exhaustivo
`crearModelo` declara que devuelve `LanguageModel`. Si agregas `'mistral'` al enum de `AI_PROVIDER` y olvidas su `case`, la función podría terminar sin `return`. Con `strict`, TypeScript lo rechaza: `error TS2366: Function lacks ending return statement and return type does not include 'undefined'.` Lo comprobé con un ejemplo mínimo.

### Alternativas
- El AI Gateway de Vercel: `LanguageModel` acepta un string y el SDK lo manda al gateway. Una sola key para muchos proveedores, pero agrega un intermediario y otro servicio que pagar.
- `createProviderRegistry` del AI SDK: registras varios proveedores y pides modelos con ids tipo `'anthropic:...'`. Sirve si en la misma app usas varios modelos a la vez. Aquí basta uno.
- Una clase por proveedor con `useClass`: más archivos, y cada clase repetiría lo que el AI SDK ya normaliza.

### Errores típicos
- Olvidar el provider o escribir mal el token: `Nest can't resolve dependencies of the LlmService (?). Please make sure that the argument Symbol(LLM_MODEL) at index [0] is available in the LlmModule module.` El `?` marca el parámetro que no encontró.
- Olvidar `inject: [ConfigService]`: la factory recibe `undefined` y la app no levanta con `TypeError: Cannot read properties of undefined (reading 'get')`.
- Exportar el modelo "por si acaso": cualquier módulo podría saltarse `LlmService`. En la 2.3 se exporta solo el service.
- Key falsa o vencida: la app levanta igual y falla en la primera pregunta (lección 2.6).

### Para leer más
- https://docs.nestjs.com/fundamentals/custom-providers
- https://docs.nestjs.com/modules
- https://ai-sdk.dev/docs/foundations/providers-and-models
