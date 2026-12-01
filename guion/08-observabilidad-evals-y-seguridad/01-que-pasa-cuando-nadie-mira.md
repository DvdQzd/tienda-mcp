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
