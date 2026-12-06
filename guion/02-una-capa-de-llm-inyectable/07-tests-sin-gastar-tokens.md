# 2.7 Tests sin gastar tokens

> Módulo 2 · Una capa de LLM inyectable · 12 min · código: rama `modulo-02`

**Objetivo:** testear la app completa reemplazando solo el modelo, sin llamar a ninguna API.

## Antes de grabar
- Estado de partida: fin de la lección 2.6 (filtro de errores y loop de streaming).
- Sin Docker y sin la app corriendo: los tests levantan su propia instancia.
- `.env` válido: con `AI_PROVIDER=mock` o el de la 2.6. `test/asistente.spec.ts` importa `AppModule`, que lee y valida el `.env`; si la config es inválida, esos tests no arrancan.
- Archivos abiertos: `package.json`.

## En pantalla
1. Terminal: `npm install -D vitest unplugin-swc @swc/core @nestjs/testing supertest @types/supertest`
2. En `package.json`, los scripts `"test": "vitest run"` y `"test:watch": "vitest"`.
3. Crear `vitest.config.mts`:

```typescript
// SWC compila los decoradores con su metadata, que Nest necesita para la inyección.
export default defineConfig({
  test: {
    include: ['test/**/*.spec.ts'],
    environment: 'node',
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
```

4. `test/llm.service.spec.ts` (2 tests): `new LlmService(modeloFijo('¡Hola!'))`, sin Nest. Un test revisa el texto y el uso; el otro usa `modelo.doGenerateCalls` para comprobar que las instrucciones llegan como mensaje `system`.
5. `test/asistente.spec.ts` (14 tests), la función clave:

```typescript
// Levanta la app completa reemplazando solo el modelo. Ningún test llama a una API real.
async function crearApp(modelo: MockLanguageModelV4): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(LLM_MODEL)
    .useValue(modelo)
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}
```

   Recorrer los casos: `preguntar` responde con el eco, la pregunta vacía da 400, el stream entrega el texto completo, una key inválida da 502 y, en streaming, un error antes del primer texto también da 502. Los dos últimos usan un `MockLanguageModelV4` que lanza un `APICallError` con `statusCode: 401`. Dos más: un modelo que lanza `new DOMException('The operation timed out.', 'TimeoutError')` da 504 con «tardó demasiado», y `stock-bajo` con `umbral=abc` o `-1` da 400. Con `umbral=` vacío responde lo mismo que sin umbral. Y el bloque «Errores del proveedor en streaming»: con un `APICallError` 429 y uno 504, `/preguntar` y `/stream` dan el mismo código y mensaje, tanto si el error llega antes del primer texto como a la mitad (ahí, como última línea `[error 429] ...` de un 200).
6. `test/env.spec.ts` (4 tests): de paso, dejamos testeada la validación del `.env` del módulo 1 (`validarEnv`).
7. Terminal: `npm test`.

## Decir sí o sí
- Se levanta la app completa y se reemplaza solo `LLM_MODEL` con `overrideProvider`. Por eso valió la pena el token de inyección de la 2.2.
- Los errores del proveedor se simulan con un mock que lanza `APICallError`: probamos el 502, el 429 y el 504 sin red y sin key, también a mitad del stream.
- `doGenerateCalls` guarda lo que le llegó al modelo: así se testea lo que le mandamos, no solo lo que responde.
- SWC es necesario porque Nest depende de la metadata de los decoradores para inyectar dependencias. `unplugin-swc` compila los tests con SWC, que genera esa metadata, en vez del compilador por defecto de Vite. Es la receta que da la documentación de Nest para Vitest.
- Estos tests son rápidos, gratis y siempre dan lo mismo: se pueden correr en cada cambio.

## Cierre
- `npm test`: 3 archivos y 20 tests en verde (2 de `LlmService`, 14 del asistente y de la API, 4 de `validarEnv`).
- "Todo funciona sin gastar un peso. En la última lección del módulo lo conectamos a un modelo de verdad."

## A fondo

### Qué es Vitest y qué hace cada pieza
Vitest es un test runner construido sobre Vite. `vitest run` corre todo una vez (lo que usa `npm test`); `vitest` a secas queda mirando cambios. En `vitest.config.mts`:

- `include: ['test/**/*.spec.ts']`: solo esos archivos son tests.
- `environment: 'node'`: los tests corren en Node, sin un DOM simulado.
- `plugins: [swc.vite({ module: { type: 'es6' } })]`: compila TypeScript con SWC y emite módulos ES, que es lo que Vite espera.

La extensión `.mts` hace que Node trate el archivo de config como módulo ES aunque el proyecto no tenga `"type": "module"`.

### Por qué SWC: la metadata de decoradores
En este proyecto Vitest 5.1.2 corre sobre Vite 8.4.0. En Vite 8, la transformación de TypeScript por defecto la hace Oxc (antes era esbuild). El plugin `unplugin-swc` apaga las dos (`esbuild: false`, `oxc: false`) y compila con SWC. Lee el `tsconfig.json`: como hay `experimentalDecorators`, activa `legacyDecorator` y `decoratorMetadata` según `emitDecoratorMetadata`.

Esa metadata (`design:paramtypes`) es la que le dice a Nest que el constructor de `AsistenteController` pide un `LlmService`. Sin ella, Nest 12 avisa al arrancar con algo como:

```
The AsistenteController has no decorator metadata, so nothing says what to inject as the argument at index [0], and it will be undefined.
```

Y en el primer request: `TypeError: Cannot read properties of undefined (reading 'generar')`.

`LlmService` se salvaría igual, porque pide el modelo con `@Inject(LLM_MODEL)`, que no depende de esa metadata. Lo mismo `LLM_MODEL`, que declara `inject: [ConfigService]`.

No probé si Oxc con la configuración por defecto de Vite 8 genera la metadata para estos archivos. SWC es la receta documentada y la que usa el proyecto.

### Dos niveles de tests
**Unitario, sin Nest** (`test/llm.service.spec.ts`). `new LlmService(modeloFijo('¡Hola!'))` funciona porque un constructor con decoradores sigue siendo un constructor de TypeScript. No hay contenedor ni módulos: solo el service y un modelo falso. Es el test más rápido y prueba la traducción de `usage` (`{ entrada: 12, salida: 5 }`) y que `instrucciones` llega como mensaje `system` (vía `modelo.doGenerateCalls`).

**De integración, con la app entera** (`test/asistente.spec.ts`). `crearApp` hace esto:

1. `Test.createTestingModule({ imports: [AppModule] })` arma el mismo grafo de módulos que la app real. Incluye `ConfigModule.forRoot`, que lee y valida el `.env`: por eso el `.env` tiene que ser válido.
2. `.overrideProvider(LLM_MODEL).useValue(modelo)` reemplaza la receta del token antes de crear nada. `crearModelo` nunca corre, así que no se crea ningún proveedor real ni se lee ninguna key.
3. `.compile()` instancia todo. `LlmService` recibe el mock por el mismo `@Inject(LLM_MODEL)` de siempre.
4. `createNestApplication()` y `app.init()` registran rutas, pipes y filtros. No llaman `listen`.
5. `request(app.getHttpServer())`: supertest recibe el servidor HTTP sin escuchar y lo levanta en un puerto libre de `127.0.0.1` para cada request. No usa el puerto 3000.

Lo que se prueba es el camino completo: body parser, `ZodValidationPipe`, controlador, `LlmService`, `generateText` o `streamText`, `LlmErrorFilter` y la respuesta HTTP. Solo lo que hay detrás de `doGenerate` es falso.

El servidor MCP no se monta en los tests. En `main.ts`, `/mcp` se conecta con `app.connectMicroservice({ strategy: mcp })`, y `crearApp` no hace eso.

### Simular errores sin esperar
- **Key inválida.** `keyInvalida()` crea un `APICallError` con `statusCode: 401` e `isRetryable: false`. El SDK no reintenta y el test termina al tiro.
- **Timeout.** El mock lanza `new DOMException('The operation timed out.', 'TimeoutError')`. Es la misma clase y el mismo `name` que produce `AbortSignal.timeout`, sin esperar 30 segundos.
- **Error en streaming.** Si `doStream` lanza, `streamText` lo convierte en una parte `error`, el loop la relanza y el filtro responde 502.
- **Error a mitad del stream.** `fallaAMitad(error)` arma un `MockLanguageModelV4` cuyo `doStream` devuelve un `simulateReadableStream` con un `text-delta` (`Hola, `) y después una parte `{ type: 'error', error }`. El test espera un 200 que empieza con `Hola, ` y termina con la línea `[error 429] ...` o `[error 504] ...`.

Ojo con los 429 y 504: un `APICallError` con esos códigos es reintentable por defecto. El SDK esperaría 2 y 4 segundos, y el test chocaría con el timeout por defecto de Vitest (5000 ms). Como `maxRetries` está fijo en `LlmService`, `errorDelProveedor` crea el error con `responseHeaders: { 'retry-after-ms': '0' }`: el SDK respeta ese header y reintenta sin esperar. Así se prueba el camino real, con los 3 intentos y el `RetryError` al final.

### afterEach(() => app?.close())
Cada test crea su propia app. `close()` la cierra y corre los hooks de apagado. Sin eso, Vitest puede terminar con recursos abiertos o con apps de un test que interfieren con el siguiente. El `?.` cubre el caso en que `crearApp` falló y `app` quedó sin asignar.

### Alternativas
- Tests contra la API real: prueban el proveedor de verdad, pero cuestan plata, son lentos y fallan por razones ajenas (red, límites, respuestas no deterministas). Sirven como prueba manual, como la 2.8.
- Interceptar HTTP (nock, msw): prueban el formato exacto de un proveedor. Atan los tests a una API que no controlas.
- `vi.mock` de `LlmService`: más simple, pero deja sin probar `generateText`, los reintentos y el filtro.

### Errores típicos
- `Configuración inválida:` al correr los tests: el `.env` tiene un proveedor real sin modelo o sin key. `AppModule` lo valida igual que al arrancar.
- `Cannot read properties of undefined (reading 'generar')` más el aviso de metadata: falta el plugin de SWC en `vitest.config.mts`.
- Un test que pasa solo y falla junto a otros: revisa que cada uno cree su app y que `afterEach` la cierre.
- `Test timed out in 5000ms`: algún error reintentable está haciendo esperar al SDK.

### Para leer más
- https://docs.nestjs.com/fundamentals/testing
- https://docs.nestjs.com/recipes/swc
- https://ai-sdk.dev/docs/ai-sdk-core/testing
- https://vitest.dev/config/
