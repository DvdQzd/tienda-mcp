# 2.1 Un modelo de mentira

> Módulo 2 · Una capa de LLM inyectable · 10 min · código: rama `modulo-02`

**Objetivo:** tener un modelo de prueba que responde sin API key, para trabajar todo el módulo (y testear) sin gastar tokens.

## Antes de grabar
- Estado de partida: rama `modulo-01` con `npm install` hecho.
- Sin Docker: este módulo no usa Postgres ni Redis.
- `.env`: sin `.env`, o con `AI_PROVIDER=mock`.
- Archivos abiertos: `package.json` y `src/config/env.ts`.

## En pantalla
1. `package.json`: `ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai` y `@ai-sdk/google` ya vienen desde el módulo 1. En `src/config/env.ts`, `AI_PROVIDER` tiene `.default('mock')`: el mock existe en la config, pero todavía no en el código.
2. Terminal: `npm install @ai-sdk/provider` (solo lo usamos para los tipos del mock).
3. Crear `src/llm/modelo-mock.ts` con `crearModeloMock()`:

```typescript
export function crearModeloMock(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: 'eco',
    doGenerate: async (opciones) => {
      const texto = responder(opciones);
      return {
        content: [{ type: 'text', text: texto }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: uso(opciones, texto),
        warnings: [],
      };
    },
    doStream: async (opciones) => { /* paso 5 */ },
  });
}
```

4. Escribir `responder()`: toma el último mensaje del usuario y arma el eco `[mock] Recibí tu pregunta: «…». Configura AI_PROVIDER para usar un modelo real.`
5. Completar `doStream` con `simulateReadableStream` (`chunkDelayInMs: 30`) y recorrer las partes: `stream-start`, `text-start`, un `text-delta` por palabra, `text-end` y `finish` con el uso.
6. Escribir `uso()`: cuenta palabras como si fueran tokens, solo para que el uso no llegue vacío.
7. Terminal: `npx tsc --noEmit`.

## Decir sí o sí
- Para el AI SDK, un modelo es un objeto con dos métodos: `doGenerate` (respuesta completa) y `doStream` (por partes). Los proveedores reales los implementan llamando a su API; el mock los implementa con un eco.
- `MockLanguageModelV4` viene en `ai/test` y `simulateReadableStream` en `ai`: los dos son parte del AI SDK, no una librería aparte.
- El mock responde un eco de la pregunta, así que se nota de inmediato que no es un modelo real.
- El streaming simulado manda una palabra cada 30 ms: en la lección 2.5 se va a ver llegar el texto por partes.
- El conteo de tokens es aproximado (palabras, no tokens reales).
- Con esto se puede seguir el curso sin API key, y los tests de la lección 2.7 no gastan tokens.

## Cierre
- `npx tsc --noEmit` termina sin errores.
- "Todavía nadie usa este modelo. En la próxima lección hacemos que el `.env` decida entre el mock y un proveedor real."

## A fondo

### Qué es un LanguageModel en el AI SDK 7
El AI SDK tiene dos capas. El paquete `ai` trae las funciones que usa tu app: `generateText`, `streamText` y compañía. El paquete `@ai-sdk/provider` trae la especificación: el contrato que cada proveedor tiene que cumplir. `@ai-sdk/anthropic`, `@ai-sdk/openai` y `@ai-sdk/google` implementan ese contrato, cada uno contra su API.

En la versión instalada (`ai` 7.0.186, `@ai-sdk/provider` 4.0.39), el tipo `LanguageModel` que exporta `ai` es una unión:

```ts
type LanguageModel = GlobalProviderModelId | LanguageModelV4 | LanguageModelV3 | LanguageModelV2;
```

El primer caso es un string, como `'anthropic/claude-...'`. Si le pasas un string, el SDK lo resuelve con el proveedor global, que por defecto es el AI Gateway de Vercel. En el curso no usamos esa vía: siempre pasamos un objeto. Las versiones V3 y V2 existen para compatibilidad con proveedores antiguos; el SDK las adapta a V4 por dentro.

Un `LanguageModelV4` es un objeto con:

- `specificationVersion: 'v4'`, `provider` y `modelId` (en el mock: `'mock'` y `'eco'`).
- `supportedUrls`: qué URLs de archivos el modelo puede leer directo, sin que el SDK las descargue.
- `doGenerate(opciones)`: devuelve la respuesta completa.
- `doStream(opciones)`: devuelve un stream de partes.

El prefijo `do` es intencional: la documentación del tipo dice que es para que nadie los llame directo por accidente. Tu código llama a `generateText`, y `generateText` llama a `doGenerate`.

### Qué le llega al modelo
`doGenerate` y `doStream` reciben un `LanguageModelV4CallOptions`. El campo clave es `prompt`, un arreglo de mensajes ya normalizados. Para la pregunta de la lección 2.4, el mock recibe exactamente esto (lo comprobé con `generateText` y un `MockLanguageModelV4`):

```json
[
  {"role":"system","content":"Eres el asistente de una tienda online chilena de poleras y polerones.\n..."},
  {"role":"user","content":[{"type":"text","text":"¿Tienen polerones grises?"}]}
]
```

El mensaje `system` trae un string. El mensaje `user` trae un arreglo de partes, porque un usuario también puede mandar archivos. Por eso `responder()` busca el último mensaje `user` y junta solo las partes `text`. Además llegan `maxOutputTokens`, `temperature`, `tools`, `abortSignal`, `headers` y otros campos: todos los ajustes de la llamada.

### Qué devuelve doGenerate
Un objeto con `content` (arreglo de partes: texto, llamadas a herramientas, etc.), `finishReason`, `usage` y `warnings`. Dos detalles de V4:

- `finishReason` es un objeto: `{ unified: 'stop', raw: undefined }`. `unified` es el motivo normalizado (`stop`, `length`, `content-filter`, `tool-calls`, `error`, `interrupted`, `other`). `raw` es el valor original del proveedor.
- `usage` viene anidado: `inputTokens: { total, noCache, cacheRead, cacheWrite }` y `outputTokens: { total, text, reasoning }`.

`generateText` aplana ese `usage` antes de dártelo: `resultado.usage.inputTokens` es un número (el `total`), y también trae `totalTokens` y detalles. Por eso en la 2.3 `resumirUso` lee `uso.inputTokens` directo.

### Cómo funciona doStream y simulateReadableStream
`doStream` devuelve `{ stream }`, un `ReadableStream` de partes de bajo nivel. Las que usa el mock:

1. `stream-start`: abre el stream y trae las advertencias.
2. `text-start` con un `id`: empieza un bloque de texto.
3. `text-delta` con `id` y `delta`: un pedazo de texto.
4. `text-end`: cierra el bloque.
5. `finish`: motivo de término y uso de tokens.

El `id` agrupa los deltas de un mismo bloque. Anthropic, por ejemplo, usa el índice del bloque de contenido como `id`. La especificación tiene más partes: `reasoning-*`, `tool-input-*`, `response-metadata`, `error`, `raw`.

`simulateReadableStream` crea un `ReadableStream` de tipo pull: entrega un chunk solo cuando alguien lo lee. Antes del primero espera `initialDelayInMs` (0 por defecto) y antes de cada uno de los siguientes, `chunkDelayInMs`. Con `chunkDelayInMs: 30`, `stream-start` sale al tiro, `text-start` a los 30 ms y la primera palabra a los 60 ms.

### Cómo está hecho MockLanguageModelV4
Mirando su código en `ai/dist/test/index.js`: el constructor envuelve tu `doGenerate` y guarda cada llamada en `doGenerateCalls` (igual con `doStream` y `doStreamCalls`). Acepta tres formas:

- Una función: se llama con las opciones (lo que hace nuestro mock).
- Un objeto: se devuelve siempre el mismo resultado (lo usa `test/llm.service.spec.ts`).
- Un arreglo: un resultado distinto por cada llamada, en orden.

Si no defines uno de los dos métodos, el valor por defecto lanza `Error('Not implemented')`.

### El conteo de tokens del mock
`uso()` cuenta palabras del `JSON.stringify` del prompt. Con las instrucciones y la pregunta de la 2.4 da 37 de entrada. La salida (`[mock] Recibí tu pregunta: «¿Tienen polerones grises?». Configura AI_PROVIDER para usar un modelo real.`) da 14. Un tokenizador real cuenta distinto, y cada proveedor tiene el suyo.

### Por qué un mock a nivel de especificación
Alternativas reales:

- `vi.mock('ai')`: reemplazar el módulo entero. Acopla el test a cómo llamas al SDK, y no prueba la conversión del prompt ni del uso.
- Interceptar HTTP (nock, msw): prueba el formato de un proveedor específico. Es más lento de escribir y se rompe cuando el proveedor cambia su API.
- Un modelo que cumple el contrato: `generateText` y `streamText` corren de verdad, con reintentos, timeouts y conversión de partes. Solo cambia lo que hay detrás de `doGenerate`. Es la opción del curso.

### Por qué instalar @ai-sdk/provider
Solo lo usamos para tipos (`LanguageModelV4CallOptions`, `LanguageModelV4Usage`), que desaparecen al compilar. Igual conviene declararlo en `package.json`: importar un paquete que solo llega como dependencia de otro funciona por casualidad. `ai` 7.0.186 depende de `@ai-sdk/provider` en la versión exacta 4.0.39. Si instalas otra, npm puede dejar dos copias. Revísalo con `npm ls @ai-sdk/provider`: lo sano es una sola versión (las demás aparecen como `deduped`). En la lección 2.6 se ve por qué importa.

### Errores típicos
- `Error: Not implemented`: el mock no tiene `doStream` (o `doGenerate`) y algo lo llamó.
- Error de tipos en `finishReason: 'stop'`: en V4 es un objeto, no un string. Pasa al copiar ejemplos de versiones anteriores.
- Error de tipos en `usage: { inputTokens: 10 }`: en V4 cada campo es un objeto con `total` y el detalle.
- El stream no se ve por partes: revisa `chunkDelayInMs` y que el cliente no esté juntando la salida (`curl -N`, lección 2.5).

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/testing
- https://ai-sdk.dev/docs/foundations/providers-and-models
