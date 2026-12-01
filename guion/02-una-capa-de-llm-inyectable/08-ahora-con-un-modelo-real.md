# 2.8 Ahora con un modelo real

> Módulo 2 · Una capa de LLM inyectable · 6 min · código: rama `modulo-02`

**Objetivo:** cambiar a Claude, OpenAI o Gemini editando solo el `.env`.

## Antes de grabar
- Estado de partida: rama `modulo-02` (o fin de la lección 2.7).
- Sin Docker. Con internet.
- Una API key real de Anthropic y, para el cambio de proveedor, una de Google. Revisar en la documentación de cada proveedor el id del modelo vigente el día de la grabación.
- Ojo: no mostrar la key en pantalla. Tenerla ya pegada en el `.env` y tapar esa línea, o mostrar el archivo sin esa línea.
- Archivos abiertos: `.env` y `.env.example`.

## En pantalla
1. `.env` con:

```
AI_PROVIDER=anthropic
AI_MODEL=claude-haiku-5-5
ANTHROPIC_API_KEY=sk-ant-...
```

2. Reiniciar `npm run start:dev` (el `.env` se lee al arrancar). En la consola: `IA:       anthropic`.
3. El mismo `curl` de la 2.4:

```bash
curl -X POST localhost:3000/asistente/preguntar -H 'content-type: application/json' \
  -d '{"pregunta":"¿Tienen polerones grises?"}'
```

   Ahora responde un modelo real: dice que todavía no tiene acceso al stock, como le pedimos en las instrucciones. El `uso` trae tokens reales.
4. `curl -N` a `/asistente/stream`: el texto llega por partes, ahora al ritmo del modelo.
5. Cambiar de proveedor: editar tres líneas (`AI_PROVIDER=google`, `AI_MODEL` con un modelo de Gemini, como el `gemini-flash-latest` del `.env.example`, y `GOOGLE_GENERATIVE_AI_API_KEY`). Reiniciar y repetir el `curl`.
6. Opcional: un id de modelo mal escrito. La app levanta, pero la pregunta responde `502` con `"El proveedor de IA rechazó la petición. Revisa AI_MODEL en tu .env (¿el id del modelo está bien escrito?)."`, y la consola de Nest muestra el motivo que dio el proveedor.

## Decir sí o sí
- Cambiar de proveedor es editar el `.env` (proveedor, modelo y su key) y reiniciar. No se toca código.
- El id del modelo hay que revisarlo en la documentación de cada proveedor, porque cambian seguido. Por eso el curso no deja ninguno fijo en el código.
- El `.env` está en `.gitignore`: la key nunca se sube al repo.
- Los tests siguen igual: reemplazan el modelo, así que nunca usan la key del `.env`.

## Cierre
- `curl` a `/asistente/preguntar` responde con un modelo real, y `npm test` sigue con 13 tests en verde.
- "Por ahora el modelo responde texto libre. En el módulo 3 le pedimos datos con forma: salida estructurada validada con Zod."
