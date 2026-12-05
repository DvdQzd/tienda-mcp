# 8.1 Qué pasa cuando nadie mira

> Módulo 8 · Observabilidad, evals y seguridad · 5 min · código: rama `modulo-07` (punto de partida)

**Objetivo:** mostrar que un asistente puede fallar sin que nadie se entere y plantear las tres preguntas que responde el módulo.

## Antes de grabar
- Rama `modulo-07`, `npm install` hecho.
- `docker compose up -d` (Postgres y Redis).
- `.env` con `AI_PROVIDER=mock`: el mock sirve justo para esta demo, porque responde algo que "funciona" pero no contesta la pregunta.
- Dos terminales: una con `npm run start:dev` (los logs a la vista) y otra para `curl`.

## En pantalla
1. Segunda terminal, una pregunta sobre cambios:
   ```bash
   curl -s -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Puedo cambiar una polera si me quedó chica?"}'
   ```
   Esperado: `200` y una respuesta que no contesta nada (el mock usó `buscar_productos`, no `buscar_politicas`).
2. Mostrar los logs del servidor: lo único que quedó es `tool buscar_productos ok`. Ni qué se preguntó, ni cuánto costó, ni cuánto tardó, ni a qué request pertenece.
3. Preguntar en voz alta: si esto pasara con un modelo real a las 3 de la mañana, ¿cómo te enterarías? Mostrar una diapositiva o comentario con las tres preguntas y lo que construye el módulo para cada una:
   - **¿Qué hizo?** → trazas en `trazas_llm` y `/observabilidad` (8.2–8.4).
   - **¿Lo hace bien?** → evals con `npm run evals` (8.5–8.6).
   - **¿Se puede abusar?** → inyección de prompts, aprobación humana y límite por IP (8.7–8.9).

## Decir sí o sí
- Un asistente en producción falla en silencio: responde con un 200 y algo que suena bien. Ningún monitor de errores lo detecta.
- Para operarlo hay que contestar tres preguntas: qué hizo (trazas), si lo hace bien (evals) y si se puede abusar (seguridad). Este módulo construye una respuesta para cada una.
- Todo se agrega sin servicios nuevos: las trazas van a la misma Postgres y los evals son un script del proyecto.

## Cierre
- No hay cambios de código en esta lección: el proyecto sigue compilando como en `modulo-07`.
- En la siguiente lección hacemos que cada llamada al modelo deje una fila con su request id, tokens y duración.

## A fondo

### Por qué un asistente falla "en silencio"
Una API normal falla con ruido: una excepción, un 500, un stack trace en el log. Un monitor de errores (Sentry, las alertas de la plataforma de deploy) cuenta esos eventos y te avisa.

Un asistente con LLM falla de otra forma. La llamada al proveedor sale bien, el AI SDK devuelve texto, el controlador responde `200`. El problema está en el contenido: usó la herramienta equivocada, no citó la política o inventó un dato. Para el código eso es un éxito.

La demo con `AI_PROVIDER=mock` lo muestra bien. El mock de `src/llm/modelo-mock.ts` pide la primera herramienta de la lista (`buscar_productos`) cuando el último mensaje es del usuario, y después responde un eco del tipo `[mock] Consulté: buscar_productos (...)`. A la pregunta sobre cambios de talla no contesta nada útil, y aun así el status es `200`.

### Qué es "observabilidad" aquí
Observabilidad es poder responder preguntas sobre lo que pasó en producción sin agregar código nuevo cada vez. En sistemas distribuidos se suele hablar de tres señales:
- **Logs**: líneas de texto con eventos.
- **Métricas**: números agregados en el tiempo (llamadas por minuto, latencia).
- **Trazas**: el recorrido de un request, con cada operación que hizo y cuánto tardó.

El módulo usa una versión simple de las tres. Cada llamada al modelo deja una fila en `trazas_llm` (la "traza"), una línea en el log con el mismo request id, y `/observabilidad/resumen` agrega esas filas en métricas (llamadas, errores, costo, p50 y p95).

Ojo con el nombre: en OpenTelemetry, una *trace* es un árbol de *spans* que puede cruzar varios servicios. Aquí una traza es más modesta: una fila por llamada al modelo, unida a las demás filas del mismo request por el `request_id`.

### Por qué basta con instrumentar un solo lugar
Desde el módulo 2, todo lo que habla con el modelo pasa por `LlmService`, con cuatro métodos: `generar`, `transmitir`, `conversar` y `extraer`. Controladores, tareas de BullMQ y (desde 8.5) los evals llaman a esos métodos y no a `generateText` directo.

Esa decisión antigua es la que hace barato este módulo. Si cada controlador llamara al AI SDK por su cuenta, habría que repetir la medición en cada uno, y el primero que se olvide queda fuera de las trazas. Es el mismo argumento que se usa para tener un solo cliente HTTP en una app: un punto de paso obligado donde poner logs, reintentos y métricas.

La excepción son los embeddings: `EmbeddingsService` no pasa por `LlmService`, así que su costo no aparece en las trazas (8.3 lo dice en voz alta).

### Las tres preguntas y lo que no cubren
- **¿Qué hizo?** Trazas: qué operación, con qué herramientas, cuántos tokens, cuánto tardó y cómo terminó. No dicen si la respuesta era buena.
- **¿Lo hace bien?** Evals: casos con una respuesta que sabemos juzgar. Miden calidad sobre un set fijo, no sobre todo el tráfico real.
- **¿Se puede abusar?** Mínimo privilegio, aprobación humana y límite por IP. No eliminan la inyección de prompts; limitan el daño que puede causar.

Ninguna pieza basta sola. Las trazas te muestran un caso raro; ese caso se vuelve un eval; el eval te avisa si un cambio de prompt lo rompe de nuevo.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/telemetry
