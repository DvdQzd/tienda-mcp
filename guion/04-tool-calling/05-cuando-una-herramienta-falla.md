# 4.5 Cuando una herramienta falla

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

**Objetivo:** ver que un error dentro de una herramienta vuelve al modelo como resultado, y que el modelo lo usa para corregir.

## Antes de grabar
- Estado de partida: lo que quedó en 4.4 (esta lección no escribe código).
- `.env` con proveedor real: el mock siempre llama a `buscar_productos` y nunca se equivoca de SKU.
- `npm run start:dev` corriendo, con la terminal del servidor visible (ahí salen los logs `tool … ok/falló`).
- Abiertos: `src/productos/productos.herramientas.ts`, `src/productos/productos.service.ts` (`porSku`) y `src/productos/productos.mcp.ts` (`consultarStock`).

## En pantalla
1. Provocar el error con un SKU que no existe:
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Cuánto stock queda del SKU POL-NEGRO-M?"}'
   ```
2. Leer los `pasos`: primero `consultar_stock` con `POL-NEGRO-M` y `"ok": false`; después el modelo busca (por ejemplo `buscar_productos` con "polera negro" o `consultar_stock` con `POL-NEG-M`) y responde que quedan 3. En la terminal: `tool consultar_stock falló` y luego `… ok`.
   - Si el modelo no corrige y solo dice que el SKU no existe, también sirve: leyó el error. Se puede repetir la toma.
3. El camino del error en el código:
   - `porSku()` lanza `NotFoundException('No existe el SKU POL-NEGRO-M')`.
   - El `execute` de `consultar_stock` no tiene `try/catch`; el comentario explica por qué.
   - El AI SDK atrapa el error, lo registra como `tool-error` en el paso y le manda al modelo el mensaje del error. En `conversar()` eso queda como `ok: false`.
4. Contraste con MCP: en `productos.mcp.ts`, `consultarStock` atrapa la `NotFoundException` a mano y devuelve `isError: true`, para dejar explícito que es un caso esperado (`@rekog/mcp-nest` también convertiría el error lanzado en `isError: true`, pero lo registraría como error en el log). Con el AI SDK tampoco hace falta.

## Decir sí o sí
- No hace falta capturar el error en cada herramienta: el AI SDK lo convierte en un resultado que el modelo puede leer. Lo mismo si el modelo manda una entrada que no cumple el schema: `execute` ni se llama y el error de validación vuelve al modelo.
- Por eso los mensajes de error de tus services tienen que ser claros: ahora los lee una IA. "No existe el SKU POL-NEGRO-M" le sirve; "Error 500" no.
- Y por lo mismo, un mensaje de error no debe llevar datos internos: lo lee el modelo y puede terminar en la respuesta al usuario.
- La línea "si una herramienta falla, revisa lo que enviaste y corrige" de las instrucciones empuja al modelo a reintentar en vez de rendirse. Cada reintento es un paso más.

## Cierre
- Los `pasos` muestran un `ok: false` seguido de un `ok: true`, y la respuesta trae el stock correcto (3).
- "Corregir cuesta pasos. ¿Qué pasa si el modelo nunca termina? Eso es la siguiente lección: límites."

## A fondo

### Tres formas de fallar, un mismo camino
Probé con el AI SDK 7.0.186 instalado qué le llega al modelo en cada caso. Los tres terminan igual: una parte `tool-error` en el paso y, en el request siguiente, un mensaje de rol `tool` con `output: { type: "error-text", value: "..." }`.

1. **El `execute` lanza.** `porSku('POL-NEGRO-M')` lanza `NotFoundException`. El AI SDK la atrapa en `executeToolCall` y arma el texto con `error.toString()`, o sea `nombre: mensaje`:
   ```text
   NotFoundException: No existe el SKU POL-NEGRO-M
   ```
2. **La entrada no cumple el schema.** Por ejemplo, `ajustar_stock` con `cantidad: 0` y `motivo: "ab"`. `execute` no se llama. El modelo recibe un texto largo que empieza con `AI_InvalidToolInputError: Invalid input for tool ajustar_stock:` y trae el detalle de Zod, incluido el mensaje del `.refine`: "La cantidad no puede ser 0".
3. **El modelo inventa una herramienta.** El modelo recibe:
   ```text
   AI_NoSuchToolError: Model tried to call unavailable tool 'inventada'. Available tools: buscar_productos, consultar_stock, productos_stock_bajo.
   ```

En los casos 2 y 3 la llamada queda marcada con `invalid: true` y `dynamic: true`. En `conversar()` las tres aparecen igual en `pasos`: `ok: false`, con la `entrada` que mandó el modelo.

### Qué ve el proveedor
Con Anthropic, el `error-text` se traduce a un `tool_result` con `is_error: true` y el texto en `content`. La guía de Anthropic dice que, con `is_error`, el modelo puede reintentar o explicarle el error al usuario. Con OpenAI no hay campo de error: el texto va en el `output` del `function_call_output`, y el modelo lo deduce del contenido. Por eso el **texto** del mensaje importa tanto.

### El mismo error, tres destinos distintos
La misma `NotFoundException` termina distinto según la puerta:
- **REST** (`GET /productos/POL-NEGRO-M`): Nest la convierte en un 404 con JSON.
- **MCP** (`consultar_stock`): el `try/catch` devuelve `isError: true` con el mensaje. Es lo que pide la especificación de MCP: los errores de ejecución van en el resultado, para que el modelo pueda corregir.
- **Asistente** (`/asistente/chat`): el AI SDK la vuelve texto para el modelo, y la respuesta HTTP es 200. El error nunca llega a Nest ni a `LlmErrorFilter`.

Es la gracia de que el service lance excepciones de dominio con buen mensaje: cada puerta las traduce a su idioma.

### Por qué no un `try/catch` en cada `execute`
Podrías atrapar y devolver `{ error: 'No existe' }` como resultado normal. Funciona, pero tiene costos:
- El AI SDK lo registraría como `tool-result`, y `pasos` diría `ok: true` para una llamada que falló.
- Con Anthropic se pierde `is_error: true`.
- Repites código en cada herramienta.

Atrapar sí tiene sentido para **traducir** un error: cambiar un mensaje técnico por uno útil para el modelo.

### Cuidado con los errores que no esperabas
El AI SDK atrapa **cualquier** error, no solo los tuyos. Un bug que lance `TypeError: Cannot read properties of undefined (reading 'stock')` también viaja al modelo, con nombre y mensaje. Con una base de datos (módulo 5), un error del driver puede traer nombres de tablas o fragmentos de SQL. El modelo puede repetirlo en la respuesta.

Una defensa razonable, si te preocupa: envolver el `execute` para dejar pasar las excepciones de dominio (`HttpException`) y cambiar el resto por un mensaje genérico ("Error interno al consultar el stock"), registrando el original en el log. El proyecto no lo hace todavía.

### Corregir cuesta pasos
En la demo, el camino típico son tres llamadas al modelo: el SKU equivocado, la búsqueda o el SKU corregido, y la respuesta. Con `maxPasos: 5` queda margen para un solo error más. Si un modelo insiste con el mismo SKU, el límite de 4.6 es lo que lo detiene.

El AI SDK trae además `repairToolCall`: una función que intenta arreglar una llamada inválida (por ejemplo, pidiéndole a otro modelo que corrija el JSON) antes de devolver el error. Solo actúa en los casos 2 y 3, no cuando `execute` lanza. El proyecto no lo usa.

### Errores típicos
- **El modelo se rinde al primer error.** Mira si el mensaje le dice qué hacer. "No existe el SKU POL-NEGRO-M" invita a buscar; "Not found" no tanto.
- **El modelo repite la misma llamada fallida.** Suele pasar cuando el error no dice qué estuvo mal. Con errores de validación, revisa que los mensajes de Zod sean claros.
- **`pasos` muestra una herramienta que no existe.** Es el caso 3: el modelo inventó el nombre. Si se repite, revisa las descripciones.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
- https://modelcontextprotocol.io/specification/2025-11-25/server/tools
