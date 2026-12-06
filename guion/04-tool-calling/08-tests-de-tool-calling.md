# 4.8 Tests de tool calling

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

**Objetivo:** probar el loop, los errores, el límite y los permisos con un modelo simulado, sin gastar tokens.

## Antes de grabar
- Estado de partida: lo que quedó en 4.7.
- No se necesita `.env` ni API key: los tests inyectan su propio modelo falso.
- `test/herramientas.spec.ts` ya escrito (copiarlo de la rama `modulo-04`, son 173 líneas): en el video se recorre, no se tipea.
- Abiertos: `test/herramientas.spec.ts`, `test/env.spec.ts` y `test/buscar.spec.ts`.

## En pantalla
1. Los ayudantes del principio del archivo:
   - `texto('…')`: una respuesta final del modelo (`finishReason: stop`).
   - `llamar('consultar_stock', { sku })`: el modelo pide una herramienta (`finishReason: tool-calls`).
   - `nombresDeTools(modelo)`: qué herramientas recibió el modelo en la primera llamada.
2. `MockLanguageModelV4` con `doGenerate` como **arreglo**: una respuesta por paso, en orden. Con una **función** que siempre pide una herramienta se arma el loop infinito.
3. Recorrer los 9 tests, en tres bloques:
   - `ProductosHerramientas` (2): sin permiso, solo las tres de lectura; con permiso, aparece `ajustar_stock`.
   - `LlmService.conversar` (2): SKU equivocado → el modelo corrige → responde, revisando con `doGenerateCalls[1]` que el modelo recibió "No existe el SKU" y que `uso` suma los tres pasos (`{ entrada: 30, salida: 15 }`); y el loop cortado en `maxPasos: 3`, con 3 llamadas y `completa: false`.
   - `POST /asistente/chat` (5): un cliente y una clave equivocada no reciben `ajustar_stock`; el equipo ajusta y `GET /productos/POL-NEG-M` da 13; la resta imposible falla con `ok: false` y el stock sigue en 3; y sin pasos suficientes responde "No alcancé a terminar".
4. Dos detalles del bloque HTTP:
   - `process.env.STAFF_API_KEY` se fija **antes** de importar `AppModule`, porque `ConfigModule` lee el entorno al importarse.
   - Cada test crea su app, y cada app tiene su copia del stock (lo que hicimos en 4.7): por eso el test de la resta imposible ve 3 y no 13.
5. En `test/env.spec.ts`, el test nuevo: una `STAFF_API_KEY` de menos de 16 caracteres no deja arrancar.
6. En `test/buscar.spec.ts`, el test de la búsqueda de 4.4: "polerones grises" encuentra los dos grises, "poleras negras talla m" incluye `POL-NEG-M` y "canguro l" devuelve solo `PLN-GRI-L`. Otro test revisa que "polera" y "poleras" traen solo las 4 poleras, y "polerón", "polerones" y "poleron" solo los 3 polerones.
7. Correr todo:
   ```bash
   npm test
   ```

## Decir sí o sí
- Se prueba el camino feliz, el SKU equivocado que se corrige, el loop infinito cortado y los permisos con y sin clave, sin gastar un solo token.
- El modelo falso no decide nada: tú le dictas qué herramienta pide en cada paso. Lo que se prueba es tu código: qué herramientas le entregas, qué hace con los errores y dónde corta.
- `doGenerateCalls` guarda lo que recibió el modelo en cada llamada: así se prueba qué herramientas vio y qué error leyó.

## Cierre
- `npm test` muestra `Test Files  6 passed (6)` y `Tests  34 passed (34)` (23 del módulo 3 + 9 de `herramientas.spec.ts` + 1 de `env.spec.ts` + 1 de la búsqueda).
- "El asistente ya consulta, corrige, se detiene y respeta permisos. En el módulo 5 los productos pasan a Postgres sin tocar estas herramientas."

## A fondo

### Dónde se enchufa el modelo falso
Un modelo del AI SDK es un objeto que implementa la especificación `LanguageModelV4`: tiene `doGenerate` (respuesta completa) y `doStream` (streaming). `generateText` solo llama a `doGenerate`, una vez por paso. Todo lo demás (validar entradas, ejecutar herramientas, armar mensajes, decidir si sigue) es código del AI SDK, el mismo que corre en producción.

`MockLanguageModelV4` (de `ai/test`) reemplaza solo esa pieza. Por eso estos tests prueban de verdad el loop, los errores y los límites: lo único simulado es lo que el modelo "decide".

En el bloque HTTP, el reemplazo entra por inyección de dependencias: `overrideProvider(LLM_MODEL).useValue(modelo)`. `LlmService` recibe el mock sin enterarse, igual que recibe a Anthropic u OpenAI en producción.

### Tres formas de definir `doGenerate`
Leí la implementación en `ai/src/test/mock-language-model-v4.ts`. Según lo que le pases:
- **Un objeto:** devuelve siempre lo mismo. Se usa con `texto('Hola')` en los tests de permisos, donde solo importa qué herramientas recibió el modelo.
- **Un arreglo:** en la llamada N devuelve el elemento N. Es un guion paso por paso. Si el loop llama más veces que elementos hay, recibe `undefined` y el test falla.
- **Una función:** se llama en cada paso con las opciones del request. `async () => llamar('productos_stock_bajo', {})` pide herramientas para siempre: el loop infinito que solo `stopWhen` detiene.

En los tres casos, el mock guarda cada request en `doGenerateCalls`.

### Qué hay dentro de `doGenerateCalls`
Cada elemento es lo que el AI SDK le habría mandado al proveedor, en el formato intermedio de 4.1:
- `prompt`: los mensajes (`system`, `user`, `assistant`, `tool`).
- `tools`: las herramientas, cada una con `type: 'function'`, `name`, `description` e `inputSchema` ya convertido a JSON Schema.

De ahí salen las dos aserciones clave:
- `nombresDeTools(modelo)` lee `doGenerateCalls[0].tools`. Prueba el permiso donde importa: en lo que **recibe** el modelo, no en lo que dice responder.
- `JSON.stringify(modelo.doGenerateCalls[1].prompt.at(-1))` es el mensaje de rol `tool` del segundo paso. Contiene el `error-text` `"NotFoundException: No existe el SKU POL-NEGRA-M"`. Prueba que el error volvió al modelo.

### Los ayudantes, por dentro
`texto()` y `llamar()` arman un `LanguageModelV4GenerateResult` a mano:
- `content`: las partes. Un `tool-call` lleva `input` como **string** JSON (`JSON.stringify(input)`), igual que lo entrega un proveedor real. El AI SDK lo parsea y valida.
- `finishReason: { unified, raw }`: el motivo normalizado y el original del proveedor (aquí `undefined`).
- `usage`: con la forma detallada de V4 (`inputTokens.total`, `noCache`, `cacheRead`...). `resumirUso()` termina leyendo los totales.
- El contador `id` da un `toolCallId` distinto a cada llamada (`c1`, `c2`...). El AI SDK usa ese id para amarrar llamada y resultado.

### Por qué importar `AppModule` dentro de `beforeAll`
`ConfigModule.forRoot({ validate: validarEnv })` se evalúa cuando se evalúa el decorador `@Module` de `AppModule`, es decir, al importar el archivo. Si el `import` estuviera arriba, `STAFF_API_KEY` todavía no existiría y ningún test con clave funcionaría. Por eso el test fija `process.env.STAFF_API_KEY` y recién después hace `await import('../src/app.module')`. El `typeof import(...)` de arriba es solo un tipo: no carga nada.

### Qué prueba cada test, y qué no
- **Permisos (2 unitarios + 2 HTTP):** el set de herramientas según `puedeEscribir`, y que una clave equivocada no habilita la escritura. El header recorre el camino real: Express, `@Headers` y `AccesoService`.
- **Corrección de errores:** que un `tool-error` no corta el loop y que el modelo recibe el mensaje.
- **Límite:** con `maxPasos: 3`, exactamente 3 llamadas y `completa: false`.
- **Escritura:** que `ajustar_stock` cambia el stock (13) y que el service protege el stock negativo (sigue en 3, `ok: false`).

Lo que **no** prueban: si un modelo real elige bien la herramienta, entiende la descripción o corrige el SKU. Eso depende del modelo y no es determinista. Se evalúa aparte, con casos reales y un proveedor de verdad. Es lo que se hizo a mano en 4.4 y 4.5.

### Errores típicos
- **`TypeError: Cannot read properties of undefined (reading 'request')` dentro del AI SDK.** El arreglo de `doGenerate` se quedó corto: el loop hizo más llamadas de las que guionaste.
- **El test de la clave pasa aunque el permiso esté roto.** Revisa que mire `doGenerateCalls[0].tools` y no solo el texto de la respuesta: el mock responde lo que le dictas.
- **Un test ve el stock que dejó otro.** Algún método volvió a usar el arreglo de módulo en vez de `this.productos`.
- **Los tests con clave fallan solo al correrlos juntos.** Otro archivo importó `AppModule` antes de fijar la variable. Cada archivo de vitest corre aislado por defecto; si cambiaste esa configuración, este orden importa.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/testing
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
