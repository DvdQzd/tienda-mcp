# 4.6 Límites

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

**Objetivo:** detectar cuándo el loop se cortó por el límite de pasos y responder algo útil en vez de un texto vacío.

## Antes de grabar
- Estado de partida: lo que quedó en 4.5.
- `.env` con `mock`: para esta demo es mejor, porque siempre pide una herramienta en el primer paso.
- `npm run start:dev` corriendo.
- Abiertos: `src/llm/llm.service.ts` y `src/asistente/asistente.controller.ts`.

## En pantalla
1. En `llm.service.ts`, agregar a `RespuestaConHerramientas`:
   ```ts
   completa: boolean; // false si se cortó por el límite de pasos o el texto quedó truncado
   ```
   y en el `return` de `conversar()`:
   ```ts
   // Si el último paso todavía pedía herramientas, se cortó por el límite de pasos;
   // 'length' o 'content-filter' = el texto quedó truncado o bloqueado.
   completa: !['tool-calls', 'length', 'content-filter'].includes(resultado.finishReason),
   ```
2. En el controlador, la respuesta de `chat()`:
   ```ts
   return {
     respuesta: resultado.completa
       ? resultado.texto
       : 'No alcancé a terminar la consulta. ¿Puedes hacer una pregunta más específica?',
     completa: resultado.completa,
     pasos: resultado.pasos,
     uso: resultado.uso,
   };
   ```
3. Demo: cambiar **temporalmente** `maxPasos: 5` por `maxPasos: 1` y repetir el `curl` de 4.4:
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Tienen polerones grises en talla L?"}'
   ```
   Se espera `"completa": false`, el mensaje "No alcancé a terminar la consulta…" y un paso `buscar_productos` con `ok: true`: la herramienta se ejecutó, pero el modelo nunca vio su resultado.
4. Volver a `maxPasos: 5` y repetir: `"completa": true`.

## Decir sí o sí
- Sin límite, un modelo confundido puede dar vueltas y gastar tokens. El límite es una decisión de producto y de costo, no solo técnica.
- Cuando se corta, `finishReason` queda en `tool-calls` y el texto viene vacío. Si no lo revisas, el usuario recibe una respuesta en blanco. Lo mismo con `length` (se acabaron los tokens de salida y la frase queda a medias) o `content-filter` (el proveedor bloqueó la respuesta).
- Las herramientas del último paso igual se ejecutan. Con herramientas de lectura da lo mismo; con una que escribe, hay que mirar los `pasos` antes de reintentar.
- Todavía no hay memoria: cada `POST /chat` parte de cero, así que "una pregunta más específica" es una pregunta nueva completa. La memoria llega en el módulo 6.

## Cierre
- Con `maxPasos: 5` (como queda en la rama), el `curl` responde `"completa": true`; `npx tsc --noEmit` sin errores.
- "Hasta ahora todo es lectura. En la siguiente lección le damos al asistente una herramienta que escribe, y eso cambia las reglas."
