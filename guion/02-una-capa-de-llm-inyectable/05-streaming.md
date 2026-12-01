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
