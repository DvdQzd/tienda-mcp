# 2.6 Cuando el proveedor falla

> Módulo 2 · Una capa de LLM inyectable · 12 min · código: rama `modulo-02`

**Objetivo:** traducir los errores del proveedor a respuestas 502, 429 o 504 claras, también en streaming.

## Antes de grabar
- Estado de partida: fin de la lección 2.5 (`/asistente/stream` con `pipeTextStreamToResponse`).
- Sin Docker, pero con internet: la key falsa tiene que llegar al proveedor para que la rechace.
- `.env` con un proveedor real y una key falsa (reiniciar `npm run start:dev` después de editarlo):

```
AI_PROVIDER=anthropic
AI_MODEL=claude-haiku-5-5
ANTHROPIC_API_KEY=sk-ant-falsa
```

- Archivo abierto: `src/asistente/asistente.controller.ts`.

## En pantalla
1. Primero el problema. `curl -i` a `/asistente/preguntar`: responde `500` con `"message":"Internal server error"`. En la consola de Nest, el error real (`APICallError`, la key inválida).
2. `curl -i -N` a `/asistente/stream`: responde **`200` con el cuerpo vacío**. El cliente no tiene cómo saber que algo falló.
3. Crear `src/llm/llm-error.filter.ts`:

```typescript
// DOMException: así llega el timeout de generateText (TimeoutError), que no es un AISDKError.
@Catch(AISDKError, DOMException)
export class LlmErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(LlmErrorFilter.name);

  catch(error: AISDKError | DOMException, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof DOMException) {
      this.logger.error(`Proveedor de IA: ${error.name} ${error.message}`);
      if (res.headersSent) return res.end();
      if (error.name === 'TimeoutError') return responderTimeout(res);
      // cualquier otro: 502 "El proveedor de IA no respondió correctamente."
    }
    // Tras agotar los reintentos, el AI SDK envuelve el último error en un RetryError.
    const causa = RetryError.isInstance(error) ? error.lastError : error;
    const status = APICallError.isInstance(causa) ? causa.statusCode : undefined;

    this.logger.error(`Proveedor de IA: ${error.message}`);

    if (res.headersSent) return res.end(); // el streaming ya había empezado

    if (status === 401 || status === 403) { /* 502: "El proveedor de IA rechazó la API key. Revisa tu .env." */ }
    if (status === 400 || status === 404) { /* 502: "…Revisa AI_MODEL en tu .env (¿el id del modelo está bien escrito?)." */ }
    if (status === 429) { /* 429: "El proveedor de IA está limitando las solicitudes. Intenta en unos segundos." */ }
    // cualquier otro: 502 "El proveedor de IA no respondió correctamente."
  }
}

// 504: "El proveedor de IA tardó demasiado en responder. Intenta de nuevo."
export function responderTimeout(res: Response) { /* … */ }
```

4. Agregar `@UseFilters(LlmErrorFilter)` al `AsistenteController`.
5. En `stream`, reemplazar `pipeTextStreamToResponse` por el loop:

```typescript
// Recorremos el stream nosotros mismos: si el proveedor falla ANTES del primer
// texto, todavía podemos responder con el status correcto (el filtro se encarga).
for await (const parte of resultado.stream) {
  if (parte.type === 'error') throw parte.error;
  // Un timeout llega como 'abort' (no como 'error'). Si no fue el cliente el que cortó
  // y todavía no mandamos texto, respondemos 504 en vez de un 200 vacío.
  if (parte.type === 'abort' && !corte.signal.aborted) {
    if (!res.headersSent) return responderTimeout(res);
    break;
  }
  if (parte.type === 'text-delta') {
    if (!res.headersSent) res.status(200).type('text/plain; charset=utf-8');
    res.write(parte.text);
  }
}
res.end();
```

6. Repetir los dos `curl`: ahora ambos responden `502` con `"El proveedor de IA rechazó la API key. Revisa tu .env."`. En la consola, la línea de `LlmErrorFilter`. En el caso del stream el error sale dos veces en la consola: una de ellas la imprime el propio AI SDK (`streamText` registra los errores por defecto).

## Decir sí o sí
- Un 401 no se reintenta y llega tal cual, como `APICallError`. Un 429 o un 5xx sí se reintentan, y si se agotan los intentos el AI SDK los envuelve en un `RetryError`: por eso el filtro mira `lastError`.
- Una key inválida es un problema nuestro con el proveedor, no del cliente: por eso respondemos 502 y no 401.
- Un 429 se responde como 429, para que el cliente sepa que puede reintentar en un rato.
- Un 400 o 404 del proveedor casi siempre es un `AI_MODEL` mal escrito: el mensaje lo dice.
- El `timeout` de `LlmService` no lanza un error del AI SDK sino una `DOMException` llamada `TimeoutError`; en streaming llega como una parte `abort`. Sin atraparla, un proveedor lento terminaría en un 500 genérico o en un 200 vacío: por eso el filtro también atrapa `DOMException` y responde 504.
- En streaming, el status se decide antes del primer byte. Por eso el loop pone el 200 recién con el primer texto: si el error llega antes, el filtro todavía puede responder 502.
- Si el streaming ya empezó, solo queda cerrar la conexión: el cliente recibe el texto cortado.
- `@Catch(AISDKError, DOMException)` atrapa solo los errores del AI SDK y el timeout. Los demás siguen al manejo normal de Nest.

## Cierre
- Con la key falsa, `/preguntar` y `/stream` responden `502` con el mensaje claro.
- Volver el `.env` a `AI_PROVIDER=mock` (o dejarlo así: los tests de la próxima lección no usan el modelo del `.env`).
- "Probar esto a mano con una key falsa sirve una vez. En la próxima lección lo dejamos en tests que corren en segundos y sin gastar tokens."

## A fondo

### Por qué sin filtro sale un 500 y un 200 vacío
**En `/preguntar`.** Nest envuelve cada handler en un `try/catch`. Lo que se lance va a los filtros de excepciones. Si ninguno lo reclama, responde el filtro base de Nest: para todo lo que no sea una `HttpException` responde `500` con `{"statusCode":500,"message":"Internal server error"}` y escribe el error en el log. Un `APICallError` no es una `HttpException`, así que termina ahí.

**En `/stream` con `pipeTextStreamToResponse`.** Según su código, esa función pone los headers y llama `res.writeHead(200)` antes de leer el primer pedazo. Después lee `textStream`, que solo deja pasar `text-delta`: las partes `error` se descartan. El error del proveedor llega como parte `error` (lo comprobé con un mock que lanza en `doStream`), así que el cliente recibe un `200` sin cuerpo. Lo único visible es el `console.error` que hace `streamText` cuando no le pasas `onError`.

### Cómo elige Nest el filtro
`@UseFilters(LlmErrorFilter)` en el controlador aplica el filtro a todas sus rutas. Nest crea la instancia por su cuenta: aquí no se inyecta nada en el filtro. Cuando algo se lanza, Nest recorre los filtros y usa el primero cuyo `@Catch(...)` calce, comparando con `exception instanceof Tipo`. `@Catch(AISDKError, DOMException)` calza con cualquier error del AI SDK (todas sus clases heredan de `AISDKError`) y con la `DOMException` del timeout. Un `BadRequestException` del pipe no calza y sigue al manejo normal: el 400 de la 2.4 no cambia.

### instanceof contra isInstance
Dentro del filtro usamos `RetryError.isInstance(error)` y `APICallError.isInstance(causa)`, no `instanceof`. Los errores del AI SDK llevan una marca: una propiedad con `Symbol.for('vercel.ai.error.AI_APICallError')`. `isInstance` busca esa marca. `Symbol.for` devuelve el mismo symbol en todo el proceso, así que funciona aunque haya dos copias del paquete en `node_modules`.

`@Catch` sí usa `instanceof`. Si alguna vez quedan dos copias de `@ai-sdk/provider` (lección 2.1), un error creado por la copia del provider no sería `instanceof` del `AISDKError` que importas desde `ai`. El filtro no lo atraparía y volverías al 500. En este proyecto hay una sola copia (4.0.39); se revisa con `npm ls @ai-sdk/provider`.

### Qué significa cada error del proveedor
Los códigos y tipos son los de la API de Anthropic. OpenAI y Google usan los mismos códigos HTTP con nombres propios.

| Status | Tipo en Anthropic | Qué significa | ¿El SDK reintenta? | Qué responde nuestra API |
| --- | --- | --- | --- | --- |
| 400 | `invalid_request_error` | Petición mal formada. Anthropic también lo usa cuando llegas a un límite de gasto que configuraste | No | 502, "Revisa AI_MODEL" |
| 401 | `authentication_error` | Key mal escrita, revocada o vencida | No | 502, "rechazó la API key" |
| 403 | `permission_error` | La key no tiene permiso para ese recurso | No | 502, "rechazó la API key" |
| 404 | `not_found_error` | No existe: típicamente un id de modelo mal escrito | No | 502, "Revisa AI_MODEL" |
| 413 | `request_too_large` | La petición es demasiado grande | No | 502 genérico |
| 429 | `rate_limit_error` | Límite de solicitudes o de gasto | Sí | 429 |
| 500 | `api_error` | Error interno del proveedor | Sí | 502 genérico |
| 504 | `timeout_error` | El proveedor no alcanzó a procesar a tiempo | Sí | 502 genérico |
| 529 | `overloaded_error` | El proveedor está sobrecargado | Sí | 502 genérico |

La columna "reintenta" sale de la regla de la 2.3: 408, 409, 429 y 500 o más son reintentables. Fíjate en el 504 del proveedor: termina en nuestro 502, no en 504. Nuestro 504 es solo para nuestro propio `timeout`.

Por qué 502 y no el mismo código: 502 Bad Gateway dice "el servidor de más allá falló". Si reenviáramos el 401, el cliente creería que su sesión con nuestra API está mal, cuando el problema es nuestra key. El 429 sí se reenvía, porque el consejo es el mismo para el cliente: espera y reintenta. 504 Gateway Timeout dice "el servidor de más allá no respondió a tiempo".

Un fallo de red (DNS, conexión rechazada) llega como `APICallError` sin `statusCode`, con un mensaje como `Cannot connect to API: ...`. Es reintentable, así que después de 3 intentos llega como `RetryError` y termina en el 502 genérico.

### El recorrido del filtro, caso a caso
1. **Key falsa en `/preguntar`.** Anthropic responde 401 con `{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}, ...}`. El provider crea un `APICallError` con `statusCode: 401`, `message: 'invalid x-api-key'` e `isRetryable: false`. Al ser el primer intento y no reintentable, `generateText` lo lanza tal cual y el filtro responde 502.
2. **429 tres veces.** El SDK espera (2 s, 4 s, o lo que diga `retry-after`) y al final lanza `RetryError`. El filtro mira `lastError`, ve el 429 y responde 429.
3. **Timeout en `/preguntar`.** Llega una `DOMException` con `name: 'TimeoutError'`. No es `AISDKError`, por eso está en el `@Catch`. Respuesta: 504.
4. **Timeout en `/stream`.** `streamText` no lanza: emite una parte `{ type: 'abort', reason: 'TimeoutError: The operation was aborted due to timeout' }` (comprobado). El loop la distingue de un corte del cliente con `corte.signal.aborted`: si fue el cliente, esa señal está abortada; si fue el timeout, no.

### Por qué el loop decide el status tarde
En HTTP el status va en la primera línea de la respuesta. Una vez que salió el primer byte del cuerpo, ya no se puede cambiar. El loop no toca `res` hasta el primer `text-delta`. Si antes llega una parte `error`, hace `throw parte.error`. Ese `throw` rechaza la promesa del handler, Nest lo atrapa y llama al filtro. Como `res.headersSent` todavía es `false`, el filtro puede responder 502 con JSON.

Si el error llega después del primer texto, `res.headersSent` ya es `true`. El filtro solo puede hacer `res.end()`: el cliente recibe un 200 con el texto cortado. Por eso los formatos de streaming más completos (SSE, el UI message stream del AI SDK) mandan los errores como un evento dentro del stream.

### Errores a mitad del stream
Si el proveedor manda un evento `error` dentro del SSE (por ejemplo `overloaded_error` después de `message_start`), el SDK lo convierte en un `StreamProviderError`. Es un `AISDKError` con `statusCode`, pero no es un `APICallError`. El filtro actual solo lee el status de un `APICallError`, así que ese caso termina en el 502 genérico, aunque el status fuera 429. Si te importa, se agrega `StreamProviderError.isInstance(causa)` al cálculo de `status`. No lo cambiamos en el código.

### El error doble en la consola
En el stream, el error sale dos veces: una del `LlmErrorFilter` y otra del `console.error` por defecto de `streamText`. Si molesta, `streamText` acepta `onError` y con eso deja de imprimir.

### Errores típicos
- Sigue saliendo `500 Internal server error`: falta `@UseFilters(LlmErrorFilter)`, o el error no es del AI SDK (un bug propio, por ejemplo). Mira el log de `ExceptionsHandler`.
- Sigue saliendo `200` vacío en el stream: todavía está `pipeTextStreamToResponse` en vez del loop.
- `ERR_HTTP_HEADERS_SENT` en la consola: algo intentó poner status o JSON después del primer `write`. El filtro lo evita revisando `res.headersSent` antes de responder.
- Un 502 "Revisa AI_MODEL" con el modelo bien escrito: puede ser un 400 por límite de gasto o un parámetro inválido. El mensaje real del proveedor está en la línea `Proveedor de IA: ...` del log.
- Respuestas que tardan unos 6 segundos antes del 429 o del 502: son los reintentos.

### Para leer más
- https://docs.nestjs.com/exception-filters
- https://ai-sdk.dev/docs/ai-sdk-core/error-handling
- https://platform.claude.com/docs/en/api/errors
