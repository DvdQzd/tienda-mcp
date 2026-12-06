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
- Cuando se corta, `finishReason` queda en `tool-calls` y el texto viene vacío, o con solo un preámbulo como «Voy a revisar el stock…». Si no lo revisas, el usuario recibe una respuesta en blanco o a medias. Lo mismo con `length` (se acabaron los tokens de salida y la frase queda a medias) o `content-filter` (el proveedor bloqueó la respuesta).
- Las herramientas del último paso igual se ejecutan. Con herramientas de lectura da lo mismo; con una que escribe, hay que mirar los `pasos` antes de reintentar.
- Todavía no hay memoria: cada `POST /chat` parte de cero, así que "una pregunta más específica" es una pregunta nueva completa. La memoria llega en el módulo 6.

## Cierre
- Con `maxPasos: 5` (como queda en la rama), el `curl` responde `"completa": true`; `npx tsc --noEmit` sin errores.
- "Hasta ahora todo es lectura. En la siguiente lección le damos al asistente una herramienta que escribe, y eso cambia las reglas."

## A fondo

### Qué significa cada `finishReason`
El AI SDK normaliza el motivo de término de cada proveedor a una lista fija. En esta versión son siete:

| Valor | Qué pasó | Ejemplo de origen |
| --- | --- | --- |
| `stop` | El modelo terminó su respuesta | Anthropic `end_turn` |
| `tool-calls` | El modelo pidió herramientas | Anthropic `tool_use`; OpenAI con un `function_call` |
| `length` | Se acabaron los tokens de salida | Anthropic `max_tokens`; OpenAI `max_output_tokens` |
| `content-filter` | El proveedor bloqueó la respuesta | Anthropic `refusal` |
| `error` | El modelo paró por un error | |
| `interrupted` | La llamada se interrumpió | |
| `other` | Cualquier otro motivo | |

`resultado.finishReason` es el del **último** paso. `completa` es `false` solo con `tool-calls`, `length` y `content-filter`, los tres casos en que el texto final no sirve tal cual. `error`, `interrupted` y `other` cuentan como completos. Es una decisión del proyecto, no una regla: si quieres ser más estricto, puedes exigir `finishReason === 'stop'`.

### Cómo llega cada caso a `completa: false`
- **Límite de pasos.** El paso 5 pide una herramienta, el AI SDK la ejecuta, la condición `isStepCount(5)` se cumple y el loop para. Último `finishReason`: `tool-calls`.
- **`length`.** El modelo se quedó sin tokens de salida. Si alcanzó a pedir herramientas en ese paso, el AI SDK **no** las ejecuta: solo ejecuta con `stop` o `tool-calls`. Y no sigue el loop.
- **`content-filter`.** Igual: no ejecuta herramientas y no sigue.

Una alternativa equivalente para el primer caso es `resultado.stoppedBy === 'stop-condition'`. Ojo con un matiz: si en el último paso permitido el modelo responde con texto, el loop termina por `model` antes de revisar `stopWhen`, y la respuesta sale completa.

### La demo, paso a paso
Con `mock` y `maxPasos: 1`:

1. Paso 0: el último mensaje es del usuario, así que el mock pide `buscar_productos` con `{}`.
2. El AI SDK valida y ejecuta `buscar()`. El paso queda con un `tool-call` y un `tool-result`.
3. `isStepCount(1)` se cumple: `steps.length === 1`. Fin.
4. `finishReason` es `tool-calls` y `text` es `""`. `completa: false`. El controlador cambia la respuesta por "No alcancé a terminar la consulta…".
5. `pasos` tiene un `buscar_productos` con `ok: true`. Se ejecutó, aunque el modelo nunca vio el resultado.

Con `maxPasos: 5`: el paso 1 recibe el resultado, el mock redacta su resumen y termina con `stop`. Dos llamadas.

### Cómo elegir el número
No hay número mágico. Cuenta los caminos reales: una búsqueda y una respuesta son 2 pasos; con un error corregido, 3; con dos consultas encadenadas, 4. Cinco deja un poco de margen sin abrir la puerta a loops largos.

El costo no crece lineal: cada paso reenvía todo lo anterior. Si cada paso agrega unos 500 tokens a la conversación, el paso 5 manda unos 2.000 más que el primero, solo de historia (cuatro pasos). El límite de pasos es, en la práctica, un límite de gasto por pregunta.

Hay otras formas de cortar, combinables en el arreglo de `stopWhen`: por tokens acumulados, por una herramienta específica (`hasToolCall`) o por tiempo, con `timeout`.

### Por qué un mensaje fijo y no el texto parcial
Con `length`, el texto puede servir a medias. Con `tool-calls`, lo que hay suele ser vacío o un preámbulo que no responde nada. El proyecto prefiere un mensaje honesto y uniforme, y deja `completa` y `pasos` en el JSON para que el cliente decida. Si un frontend quiere mostrar algo más, tiene los datos.

### El riesgo de reintentar con herramientas que escriben
Si el loop se corta después de un `ajustar_stock` exitoso y el usuario repite la pregunta, el ajuste se ejecuta **otra vez**. Sumar 10 unidades no es idempotente. Por eso el `Decir sí o sí` pide mirar los `pasos` antes de reintentar. Defensas reales para más adelante: confirmación humana (módulo 8) o una clave de idempotencia en la operación.

### Errores típicos
- **Respuesta vacía con 200.** No estás revisando `completa`, o el controlador devuelve `resultado.texto` sin mirar.
- **Siempre `completa: false` con un modelo real.** El modelo encadena más consultas de las que caben. Revisa los `pasos`: ¿repite la misma herramienta? Suele ser una descripción ambigua o un error que no le dice cómo corregir.
- **Olvidaste volver a `maxPasos: 5` después de la demo.** El test "si se acaban los pasos, responde con un mensaje claro" sigue pasando, pero el chat responde mal casi siempre.

### Para leer más
- https://ai-sdk.dev/docs/agents/loop-control
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
