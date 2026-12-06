# 2.5 Streaming

> Módulo 2 · Una capa de LLM inyectable · 8 min · código: rama `modulo-02`

**Objetivo:** enviar la respuesta por partes con `streamText` y cortar la llamada al proveedor si el cliente se va.

## Antes de grabar
- Estado de partida: fin de la lección 2.4 (`/asistente/preguntar` funcionando).
- Sin Docker. `.env` con `AI_PROVIDER=mock`.
- Archivos abiertos: `src/llm/llm.service.ts` y `src/asistente/asistente.controller.ts`. `npm run start:dev` corriendo.

## En pantalla
1. En `LlmService`, agregar `transmitir()`:

```typescript
// Devuelve el resultado en streaming: el controlador decide cómo enviarlo.
// abortSignal corta la llamada al proveedor si el cliente se desconecta (y deja de costar).
transmitir({ instrucciones, pregunta }: Consulta, abortSignal?: AbortSignal) {
  return streamText({
    model: this.modelo,
    instructions: instrucciones,
    prompt: pregunta,
    maxRetries: 2,
    timeout: 60_000,
    abortSignal,
  });
}
```

2. En el controlador, el endpoint `stream`, por ahora con la versión simple (en la 2.6 la cambiamos):

```typescript
@Post('stream')
async stream(
  @Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto,
  @Res() res: Response,
) {
  const corte = new AbortController();
  res.on('close', () => corte.abort()); // el cliente cerró la conexión

  const resultado = this.llm.transmitir({ instrucciones: INSTRUCCIONES, pregunta }, corte.signal);
  resultado.pipeTextStreamToResponse(res);
}
```

3. Demo:

```bash
curl -N -X POST localhost:3000/asistente/stream -H 'content-type: application/json' -d '{"pregunta":"hola"}'
```

   Se ve llegar el eco del mock palabra por palabra (una cada 30 ms).
4. Opcional: el mismo `curl` sin `-N`, para mostrar que curl junta la salida y se pierde el efecto.

## Decir sí o sí
- `streamText` no lleva `await`: devuelve el resultado al tiro y la llamada al proveedor sigue mientras vamos enviando.
- Con `@Res()` Nest no envía la respuesta por nosotros: la escribimos nosotros.
- El `AbortController` atado a `res.on('close')` corta la llamada al proveedor si el usuario cierra la pestaña, y así se deja de pagar por tokens que nadie va a leer.
- El timeout es de 60 segundos, más que en `generar`, porque una respuesta larga tarda en terminar de llegar.
- `-N` le dice a curl que no junte la salida: sin eso no se nota el streaming.

## Cierre
- `curl -N` muestra el texto llegando por partes.
- "Esto funciona mientras el proveedor responda bien. En la próxima lección vemos qué pasa cuando falla: la versión simple responde 200 vacío y nadie se entera."

## A fondo

### Tres tramos de streaming
El texto pasa por tres tramos, cada uno con su formato:

1. **Proveedor a tu app.** Con Anthropic, `doStream` hace el mismo `POST /v1/messages` con `stream: true`. La respuesta llega como server-sent events (SSE): líneas `event:` y `data:` separadas por una línea en blanco. El orden es `message_start`, luego por cada bloque `content_block_start`, varios `content_block_delta` y `content_block_stop`, después `message_delta` y `message_stop`. En cualquier momento pueden aparecer `ping` o `error`. Un pedazo de texto se ve así:

   ```
   event: content_block_delta
   data: {"type": "content_block_delta","index": 0,"delta": {"type": "text_delta", "text": "ello frien"}}
   ```

2. **Dentro del AI SDK.** `@ai-sdk/anthropic` traduce cada `text_delta` a una parte V4 `{ type: 'text-delta', id: '0', delta: '...' }`: lo mismo que fabrica el mock. Después `streamText` las convierte en las partes que ves en `resultado.stream`. Ahí el texto viene en `text`, no en `delta`, y aparecen partes nuevas: `start`, `start-step`, `finish-step` y `finish`. Con el mock y la pregunta `hola`, el orden comprobado es `start`, `start-step`, `text-start`, varios `text-delta`, `text-end`, `finish-step`, `finish`.

3. **Tu app al cliente.** Aquí elegimos el formato más simple: texto plano, por partes.

### Qué viaja por HTTP hacia el cliente
`pipeTextStreamToResponse(res)` lee `textStream` (solo los `text-delta`, ya como strings). Según su código: primero pone `content-type: text/plain; charset=utf-8` y llama `res.writeHead(200)`, y después escribe cada pedazo con `res.write(...)`. No espera a tener el primer texto para mandar los headers. Eso explica el 200 vacío de la 2.6.

Como la respuesta no tiene `Content-Length`, Node usa `Transfer-Encoding: chunked` (HTTP/1.1). Cada `res.write` sale como un chunk: el largo en bytes en hexadecimal, un salto de línea, los bytes y otro salto. Un `0` final marca el cierre. Para el eco del mock, los primeros chunks son `[mock] ` (7 bytes) y `Recibí ` (8 bytes, porque la `í` ocupa 2 en UTF-8):

```
7
[mock] 
8
Recibí 
...
0
```

curl junta lo que recibe antes de mostrarlo en la terminal. `-N` (`--no-buffer`) desactiva ese buffer y por eso ves llegar las palabras.

### streamText no lleva await
`streamText` devuelve el resultado al tiro y arranca la llamada al proveedor en segundo plano. Los datos se van leyendo de `stream` o `textStream`. Por dentro, cada vez que lees una de esas propiedades, el SDK hace un `tee()` del stream base: puedes tener más de un lector. Los errores no se lanzan con `throw`; llegan como partes del stream (lección 2.6).

Además, `streamText` reintenta la llamada inicial a `doStream` igual que `generateText` (`maxRetries: 2`). Un error que llega a la mitad del stream no se reintenta, salvo que configures `streamRetries`. No lo usamos.

### @Res() y quién responde
Con `@Res()`, Nest pasa al modo "específico de la librería": te entrega el objeto `Response` de Express y no envía nada por ti. Lo que devuelva el handler se ignora. Por eso funciona no hacer `await` de `pipeTextStreamToResponse`: el handler termina, pero la escritura sigue mientras haya datos. El costo de `@Res()` es que los interceptors que transforman la respuesta ya no aplican a esa ruta.

### El AbortController: cortar de verdad
`res.on('close', ...)` se dispara cuando se cierra la conexión con el cliente (por ejemplo, un Ctrl+C en curl). Ahí llamamos `corte.abort()`. La señal viaja así: `transmitir` la pasa a `streamText`, que la junta con su timeout y se la entrega a `doStream`, y el provider se la da a `fetch`. Al abortar, `fetch` cierra la conexión con el proveedor y el SDK deja de leer.

`pipeTextStreamToResponse` también escucha `close`, pero lo que hace es cancelar su lector. Nuestra señal es la que llega hasta el `fetch`.

`close` también se dispara cuando la respuesta termina normalmente. En ese caso el `abort()` llega tarde y no hace nada: el stream ya terminó.

Cuánto cobra cada proveedor por una respuesta cortada a la mitad depende del proveedor. No lo verifiqué. Lo seguro es que tu app deja de recibir tokens que nadie va a leer.

### El timeout de 60 segundos
`timeout: 60_000` es tiempo total: cubre la conexión, todos los chunks y los reintentos. Si una respuesta larga tarda más de 60 segundos en terminar, se corta aunque el texto siga llegando. Para "que no se quede colgado" sin cortar respuestas largas existen `firstChunkMs` (tiempo máximo hasta el primer chunk) y `chunkMs` (tiempo máximo entre chunks), dentro del objeto `timeout`. El curso usa el número simple.

### Alternativas de formato
- **Texto plano** (el nuestro): lo lee cualquier cliente con `fetch` y un `reader`. No puede mandar errores ni metadatos aparte del texto: en la 2.6, un error a mitad de camino va como última línea del mismo texto.
- **SSE propio** (`text/event-stream`): permite eventos con nombre (texto, error, fin) y el navegador lo lee con `EventSource`, aunque `EventSource` solo hace `GET`.
- **UI message stream del AI SDK** (`toUIMessageStreamResponse` / `pipeUIMessageStreamToResponse`): el protocolo que entiende `useChat` en el frontend. Trae partes de texto, herramientas y errores. Conviene si el frontend usa el AI SDK.

### Errores típicos
- El texto llega todo junto al final: falta `-N` en curl, o hay algo en el medio que junta la respuesta (un middleware de compresión o un proxy con buffer).
- `Error [ERR_HTTP_HEADERS_SENT]: Cannot set headers after they are sent to the client`: algo intentó cambiar el status después del primer `write`. Lo vemos en la 2.6.
- El request se queda colgado: con `@Res()`, si nunca llamas `res.end()` (o `pipeTextStreamToResponse` no termina), la conexión queda abierta.
- La respuesta se corta a los 60 segundos: es el timeout total.

### Para leer más
- https://ai-sdk.dev/docs/reference/ai-sdk-core/stream-text
- https://platform.claude.com/docs/en/build-with-claude/streaming
- https://nodejs.org/api/http.html
