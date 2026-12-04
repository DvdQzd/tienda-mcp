# 3.6 Tests de salida estructurada

> Módulo 3 · Salida estructurada · 8 min · código: rama `modulo-03`

**Objetivo:** cubrir `extraer()` y `/asistente/buscar` con tests que simulan respuestas buenas, malas y corregidas, sin llamar a ningún proveedor.

## Antes de grabar
- Estado de partida: el código como quedó al final de 3.5. Al terminar esta lección el código es igual a la rama `modulo-03`.
- Sin Docker y sin servidor corriendo: los tests usan `MockLanguageModelV4` de `ai/test` y no llaman a ningún proveedor. Ojo: `buscar.spec.ts` levanta `AppModule`, que valida el `.env` si existe; déjalo válido (lo más simple, `AI_PROVIDER=mock`).
- Se crean `test/extraer.spec.ts` y `test/buscar.spec.ts` (copiar de la rama `modulo-03` y recorrerlos; no hace falta tipearlos completos en cámara).

## En pantalla
1. `test/extraer.spec.ts`: el helper `respuesta(text)`, que arma lo que devolvería un proveedor con ese texto. El schema de prueba es chico: `talla` (enum S a XL) y `precioMaxClp`.
2. Recorrer los 5 tests de `LlmService.extraer`:
   - Devuelve el objeto cuando el modelo cumple el schema.
   - Envía el schema al modelo como formato JSON: `modelo.doGenerateCalls[0].responseFormat` tiene `type: 'json'` y el enum de tallas.
   - Si la primera respuesta no cumple, pide corregir y usa la segunda. Aquí está la clave: `doGenerate` recibe un **arreglo** de respuestas (`{"talla":"XXL"}` y después `{"talla":"XL"}`), y el test revisa que en la segunda llamada el penúltimo mensaje sea del `assistant` y el último contenga «no cumple el formato».
   - Si nunca cumple, lanza `ExtraccionFallidaError` con `respuestaDelModelo: 'tampoco'` y el modelo se llamó exactamente 2 veces.
   - Un `APICallError` (401, API key inválida) sale tal cual: no se reintenta como error de formato.
3. `test/buscar.spec.ts`, primero los 2 tests unitarios de `ProductosService.filtrar` (sin modelo): filtra y ordena por precio; `soloConStock` deja fuera lo agotado.
4. Después los 3 tests de `POST /asistente/buscar`, con la app completa y el modelo reemplazado con `overrideProvider(LLM_MODEL)`, igual que en los tests del módulo 2 (`test/asistente.spec.ts`):
   - Usa los filtros que entiende el modelo y devuelve `PLN-GRI-L` y `PLN-GRI-XL`.
   - El schema que recibe el modelo solo tiene los colores del catálogo: `"enum":["negro","blanco","gris","azul"]`.
   - Si el modelo responde `???` dos veces, la API responde 200 con `entendido: false`, `productos: []` y una `sugerencia`.
5. Terminal: `npm test`. Resultado: `Test Files  5 passed (5)` y `Tests  23 passed (23)` (los 13 del módulo 2 más 10 nuevos).

## Decir sí o sí
- `MockLanguageModelV4` acepta un arreglo de respuestas: la primera llamada recibe la primera, la segunda la segunda. Así se prueba el camino «mala y después buena» sin un modelo real.
- `doGenerateCalls` guarda lo que el AI SDK le mandó al modelo: con eso se verifica que la segunda llamada incluya la respuesta anterior y el pedido de corrección, y que el schema solo traiga los colores del catálogo.
- Se testea el contrato, no la inteligencia del modelo: que el código reaccione bien a respuestas buenas, malas y a errores del proveedor. Si el modelo entiende bien «plomo» se mide con evals, en el módulo 8.
- Estos tests no gastan tokens y corren en segundos, igual que los del módulo 2.

## Cierre
- Comprobación: `npm test` con 23 tests en verde y `npx tsc --noEmit` sin errores. El código queda igual a la rama `modulo-03`.
- Siguiente: hasta ahora el modelo devuelve datos y el código decide qué hacer con ellos. En el módulo 4 el modelo pide ejecutar herramientas (tool calling), y otra vez es el código el que decide cuáles existen y las ejecuta.

## A fondo

### Qué reemplaza `MockLanguageModelV4`
`MockLanguageModelV4` (de `ai/test`) implementa la misma interfaz que el modelo de Anthropic, OpenAI o Google: la especificación `v4` de `@ai-sdk/provider`. Para `generateText` es un modelo más. Lo único que cambia es que, en vez de hacer un request HTTP, devuelve lo que tú le diste.

Eso significa que todo lo demás corre de verdad: armar el prompt, convertir el schema de Zod a JSON Schema, parsear el texto y validarlo. Los tests de `extraer()` prueban tu código y también la parte del AI SDK de la que depende. Lo único que no prueban es al proveedor.

### La forma de la respuesta simulada
El helper `respuesta(text)` arma un `LanguageModelV4GenerateResult`, lo mismo que devuelve un proveedor después de traducir su API:

- `content`: las partes de la respuesta. Aquí una sola, `{ type: 'text', text }`.
- `finishReason: { unified: 'stop', raw: undefined }`: `unified` es el motivo normalizado por el AI SDK; `raw` sería el valor original del proveedor.
- `usage`: tokens de entrada y salida, con el detalle de caché y razonamiento.
- `warnings`: avisos del proveedor, vacío aquí.

`finishReason` importa. `generateText` solo intenta leer la salida estructurada si el motivo es `stop`, o si no es `tool-calls` y hay texto. Si simulas `content-filter` sin texto, leer `resultado.output` lanza `NoOutputGeneratedError` (lección 3.5).

### `doGenerate`: valor, arreglo o función
Así decide el mock qué devolver, según el código de `ai/test`:

```js
this.doGenerateCalls.push(options);
if (typeof doGenerate === "function") return await doGenerate(options);
else if (Array.isArray(doGenerate)) return doGenerate[this.doGenerateCalls.length - 1];
else return doGenerate;
```

- **Un valor**: todas las llamadas reciben lo mismo.
- **Un arreglo**: la llamada número N recibe el elemento N. Así se arma "mala y después buena".
- **Una función**: recibe las opciones de la llamada. Sirve para lanzar errores, como el `APICallError` del último test de `extraer.spec.ts`.

Si el arreglo es más corto que las llamadas, el elemento es `undefined` y `generateText` falla con un `TypeError` («Cannot read properties of undefined (reading 'request')»). Si subes `reintentos` a 2, los tests con arreglos de dos respuestas tienen que crecer.

### `doGenerateCalls`: lo que el SDK le mandó al modelo
Cada llamada queda guardada con sus `LanguageModelV4CallOptions`. Las tres que usan los tests:

- `prompt`: los mensajes ya normalizados. El contenido de cada mensaje pasa a ser un arreglo de partes.
- `responseFormat`: `{ type: 'json', schema }`, con el JSON Schema ya generado.
- `providerOptions`: aquí aparece `{ openai: { strictJsonSchema: false } }`.

En el test de corrección no hay `instrucciones`, así que no hay mensaje de sistema. La segunda llamada recibe esto (salida real):

```json
[
  { "role": "user", "content": [{ "type": "text", "text": "talla XXL" }] },
  { "role": "assistant", "content": [{ "type": "text", "text": "{\"talla\":\"XXL\"}" }] },
  { "role": "user", "content": [{ "type": "text", "text": "Esa respuesta no cumple el formato pedido (...)" }] }
]
```

Por eso el test usa `toMatchObject({ role: 'assistant' })` para el penúltimo, y `JSON.stringify` más `toContain` para el último: el texto está anidado dentro de `content`.

En `buscar.spec.ts` sí hay instrucciones, así que el prompt empieza con un mensaje `system`. El test del enum no mira el prompt: busca el string `"enum":["negro","blanco","gris","azul"]` dentro de `responseFormat`. Funciona porque los colores salen en el orden del catálogo (lección 3.3).

### Por qué el `APICallError` sale tal cual
El test crea el error con `isRetryable: false`. El ciclo de reintentos del AI SDK funciona así: si el error no es reintentable y fue el primer intento, relanza el error original. Si hubo reintentos antes, lo envuelve en un `RetryError`. Aquí es el primer intento, así que llega un `APICallError`.

Después, `extraer()` ve que no es `NoObjectGeneratedError` y lo relanza sin pedir corrección. Eso es lo que verifica `rejects.toBeInstanceOf(APICallError)`. Si el test no fijara `isRetryable` y el status fuera 429, valdría `true` por defecto y el AI SDK reintentaría con espera, lo que haría el test lento.

### Unitario e integración
Los dos archivos prueban a distinta altura:

- `extraer.spec.ts` crea `new LlmService(modelo)` sin Nest. Se puede porque la inyección de Nest no es más que un parámetro del constructor. Es rápido y aísla `extraer()`.
- `buscar.spec.ts` levanta `AppModule` completo con `Test.createTestingModule()`, y reemplaza el token `LLM_MODEL` con `overrideProvider(LLM_MODEL).useValue(modelo)`. Prueba el pipe, el controlador, la inyección de `ProductosService`, `filtrar()` y el plan B, todo junto, vía HTTP con `supertest`.

`overrideProvider` reemplaza el provider antes de crearlo, así que la fábrica `crearModelo()` no corre. Pero el `ConfigModule` sí valida el entorno al levantar `AppModule`. Por eso un `.env` inválido rompe `buscar.spec.ts` aunque el modelo sea un mock.

El `afterEach(() => app?.close())` cierra la app después de cada test. Sin eso, cada test deja una app de Nest abierta, con su servidor HTTP y sus recursos.

### Qué no prueban
Estos tests verifican el contrato: qué hace tu código con cada tipo de respuesta. No dicen si un modelo real entiende «plomo» o «aunque esté agotada». Eso cambia con el modelo, el prompt y las descripciones del schema, y se mide con evals (módulo 8).

### Errores típicos
- **`TypeError ... reading 'request'`**: el arreglo de `doGenerate` tiene menos respuestas que las llamadas.
- **El test del enum falla por orden**: alguien cambió el orden de `PRODUCTOS` y el enum sale en otro orden.
- **`buscar.spec.ts` falla al arrancar con un error de entorno**: el `.env` local tiene, por ejemplo, `AI_PROVIDER=openai` sin `AI_MODEL`. Usa `AI_PROVIDER=mock`.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/testing
- https://docs.nestjs.com/fundamentals/testing
