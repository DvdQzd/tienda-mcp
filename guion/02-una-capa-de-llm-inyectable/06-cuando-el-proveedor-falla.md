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
