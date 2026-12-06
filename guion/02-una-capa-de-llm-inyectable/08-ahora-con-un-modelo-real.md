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
- `curl` a `/asistente/preguntar` responde con un modelo real, y `npm test` sigue con 20 tests en verde.
- "Por ahora el modelo responde texto libre. En el módulo 3 le pedimos datos con forma: salida estructurada validada con Zod."

## A fondo

### Qué cambia al editar el .env
Nada del código. Al arrancar, `ConfigModule.forRoot` lee el `.env` una vez y `validarEnv` lo valida. Después Nest llama `crearModelo(config)`, que ahora entra al `case 'anthropic'`. El objeto que queda bajo `LLM_MODEL` es un modelo de `@ai-sdk/anthropic` en vez del mock. `LlmService`, el controlador, el filtro y los tests no se enteran.

Por eso hay que reiniciar: el `.env` no se vuelve a leer mientras la app corre, y `crearModelo` corrió una sola vez (el provider es singleton). En modo `start:dev`, el watch de Nest mira los archivos de `src/`, no el `.env`.

Una variable exportada en la terminal le gana al `.env` (lo vimos en la 1.5). Si cambias el `.env` y la consola sigue diciendo `IA:       mock`, revisa con `env | grep AI_` que no haya un `AI_PROVIDER` exportado.

### Qué viaja con un modelo real
Con Anthropic, `generar()` termina en una sola request HTTP:

- `POST https://api.anthropic.com/v1/messages`
- Headers: `x-api-key` con tu key, `anthropic-version: 2023-06-01` y `content-type: application/json`.
- Body: el id del modelo (`model`), `max_tokens`, las instrucciones en `system` y la pregunta en `messages`.

La API de Anthropic exige `max_tokens`. No lo pasamos, así que el provider usa el máximo de salida que tiene registrado para ese modelo. Si el id no está en su tabla, aplica un límite por defecto y deja una advertencia (ver errores típicos).

La respuesta trae el texto y el uso real: tokens de entrada y de salida según el tokenizador del proveedor. El provider lo traduce al formato de la 2.1 y `resumirUso` lo deja como `{ entrada, salida }`. Ya no son las palabras contadas por el mock: la misma pregunta puede dar números bastante distintos.

Con `/asistente/stream`, la request es la misma con `stream: true`, y la respuesta llega como SSE (lección 2.5). El ritmo ahora lo pone el modelo, no los 30 ms del mock.

### Por qué cambiar de proveedor es solo el .env
Tres piezas lo hacen posible:

1. `env.ts` exige el modelo y la key del proveedor elegido (`API_KEY_POR_PROVEEDOR`).
2. `crearModelo` traduce `AI_PROVIDER` a una factory del AI SDK.
3. Los tres providers cumplen la misma especificación `LanguageModelV4`. `generateText` les manda el mismo prompt normalizado y cada uno lo traduce a su API: Messages en Anthropic, Responses en OpenAI, `generateContent` en Gemini.

Lo que no se iguala solo: cada modelo responde con su estilo, tiene sus propios límites y cobra distinto. Las instrucciones que funcionan bien en uno pueden necesitar ajustes en otro.

### Por qué el id del modelo no va en el código
Los proveedores publican modelos nuevos y retiran los viejos seguido. Un id fijo en el código obliga a un deploy para cambiarlo. En el `.env`, se cambia y se reinicia. `gemini-flash-latest` es un alias que Google mueve a la versión vigente. La ventaja es no tener que tocarlo; la desventaja es que el modelo puede cambiar sin aviso y con él las respuestas.

### Cuidar la key
- El `.env` está en `.gitignore`; `.env.example` se sube sin valores.
- La key se lee una vez y vive en memoria. No aparece en los logs del filtro: `LlmErrorFilter` registra `error.message`, que para un 401 de Anthropic es `invalid x-api-key`. No verifiqué el texto exacto que devuelven OpenAI y Google para ese caso.
- Si una key se filtra (por ejemplo, en una grabación), revócala en la consola del proveedor y crea otra. Borrarla del video no alcanza.

### Errores típicos
- Id de modelo mal escrito con Anthropic: antes del error puede aparecer en la consola una advertencia del AI SDK, `The model "..." is unknown. The max output tokens have been limited to ...`, porque el id no está en la tabla del provider. Después la API responde 404 (`not_found_error`) y nuestra API, 502 con "Revisa AI_MODEL".
- 502 "rechazó la API key" con una key recién creada: revisa que sea del proveedor correcto (una key de OpenAI en `ANTHROPIC_API_KEY`) y que no tenga espacios ni comillas de más.
- 429 seguidos en una cuenta nueva: los límites de solicitudes de las cuentas nuevas suelen ser bajos. Anthropic también responde 429 cuando se alcanza un límite de gasto.

### Para leer más
- https://ai-sdk.dev/providers/ai-sdk-providers/anthropic
- https://ai-sdk.dev/providers/ai-sdk-providers/google-generative-ai
- https://platform.claude.com/docs/en/api/errors
