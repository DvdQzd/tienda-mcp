# 4.1 Cómo funciona tool calling

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

**Objetivo:** entender que el modelo solo pide una herramienta; tu código la ejecuta y le devuelve el resultado.

## Antes de grabar
- Estado de partida: rama `modulo-03` (esta lección no escribe código).
- `.env` con un proveedor real (`AI_PROVIDER`, `AI_MODEL` y su API key) para el gancho del inicio. Con `mock` solo se ve un eco.
- `npm run start:dev` corriendo.
- Abierto: el diagrama del `README.md` del módulo (o una slide que lo arme por partes).

## En pantalla
1. El problema, en la terminal:
   ```bash
   curl -X POST localhost:3000/asistente/preguntar -H 'content-type: application/json' \
     -d '{"pregunta":"¿Tienen polerones grises en talla L?"}'
   ```
   El modelo responde que no tiene acceso al catálogo (es lo que le pedimos en las instrucciones del módulo 2). No sabe nada de la tienda.
2. Armar el diagrama por partes:
   1. Tu API le manda al modelo la pregunta **y una lista de herramientas**: nombre, descripción y schema de la entrada. Nada de código.
   2. El modelo no responde texto: responde «quiero llamar `consultar_stock` con `{ "sku": "PLN-GRI-L" }`».
   3. Tu código ejecuta la herramienta (`ProductosService.porSku`).
   4. El resultado vuelve al modelo como un mensaje más, y el modelo decide: pide otra herramienta o responde.
   5. Se repite hasta que responde con texto, o hasta 5 pasos.
3. Mostrar (slide o texto) lo único que el modelo ve de una herramienta:
   ```json
   { "name": "consultar_stock",
     "description": "Devuelve el stock y precio de un producto por su SKU exacto.",
     "inputSchema": { "type": "object", "properties": { "sku": { "type": "string" } } } }
   ```

## Decir sí o sí
- El modelo nunca ejecuta nada. Responde «quiero llamar `consultar_stock` con este SKU»; tu código la ejecuta y le devuelve el resultado.
- El modelo elige entre las herramientas que tú le das. Qué herramientas existen para cada usuario lo decide tu código, no el prompt (lo vemos en 4.7).
- Cada vuelta es una llamada más al modelo: más costo y más latencia. Y en cada vuelta se reenvía todo lo anterior (pregunta, llamadas y resultados), así que los tokens de entrada crecen. Por eso hay un límite de pasos.

## Cierre
- No hay código nuevo: la API sigue igual que en `modulo-03`.
- "En la siguiente lección escribimos estas herramientas, partiendo de las que ya existen en el servidor MCP."

## A fondo

### Qué es tool calling
Tool calling (también llamado function calling) es una forma de respuesta del modelo. En vez de texto, el modelo devuelve una petición estructurada: un nombre de herramienta y un JSON con la entrada. Nada más.

El modelo no tiene red, ni base de datos, ni acceso a tu proceso. Solo genera tokens. Los proveedores lo entrenaron para que, cuando le pasas una lista de herramientas, pueda generar esa petición en un formato que la API separa del texto.

Todo lo demás lo hace tu lado: ejecutar, devolver el resultado y volver a preguntar. En este proyecto ese "tu lado" es el AI SDK dentro de `LlmService.conversar()`.

### El protocolo, mensaje por mensaje
La API del proveedor no guarda estado entre llamadas. Cada paso es un request HTTP completo, con toda la conversación hasta ahí. Así se ve la pregunta "¿Cuánto stock queda de la polera negra M?" en el formato interno del AI SDK. Es el mismo formato que vas a inspeccionar en los tests de 4.8 con `doGenerateCalls`.

Paso 1, lo que va al modelo:

```json
{
  "prompt": [
    { "role": "system", "content": "Eres el asistente de una tienda online chilena..." },
    { "role": "user", "content": [{ "type": "text", "text": "¿Cuánto stock queda de la polera negra M?" }] }
  ],
  "tools": [
    { "type": "function", "name": "buscar_productos", "description": "...", "inputSchema": { "...": "..." } },
    { "type": "function", "name": "consultar_stock", "description": "...", "inputSchema": { "...": "..." } }
  ]
}
```

Lo que vuelve: una parte `tool-call` con `toolCallId`, `toolName: "consultar_stock"` e `input: "{\"sku\":\"POL-NEG-M\"}"`, y `finishReason: "tool-calls"`. Ojo: la entrada llega como **texto JSON**. El AI SDK la parsea y la valida contra el schema antes de ejecutar nada.

Paso 2, lo que va al modelo: los mismos dos mensajes, más dos nuevos.

```json
{ "role": "assistant", "content": [{ "type": "tool-call", "toolCallId": "toolu_01...", "toolName": "consultar_stock", "input": { "sku": "POL-NEG-M" } }] },
{ "role": "tool", "content": [{ "type": "tool-result", "toolCallId": "toolu_01...", "toolName": "consultar_stock",
  "output": { "type": "json", "value": { "sku": "POL-NEG-M", "precioClp": 12990, "stock": 3, "...": "..." } } }] }
```

Lo que vuelve: texto ("Quedan 3 poleras negras talla M, a $12.990") y `finishReason: "stop"`. Se acabó el loop.

Fíjate en el detalle: el modelo "recuerda" que pidió `consultar_stock` solo porque tú le reenvías su propia petición. Por eso los tokens de entrada crecen en cada paso.

### Lo mismo, en el idioma de cada proveedor
El AI SDK traduce ese formato al de cada API. Lo verifiqué en el código de los providers instalados:

- **Anthropic** (Messages API): las instrucciones van en el campo `system`; cada herramienta es `{ name, description, input_schema }`. La respuesta trae `stop_reason: "tool_use"` y un bloque `{ type: "tool_use", id, name, input }`. El resultado vuelve en un mensaje de rol **`user`** con un bloque `{ type: "tool_result", tool_use_id, content, is_error }`. Un resultado JSON se manda como string dentro de `content`.
- **OpenAI**: `openai(modelo)` usa la Responses API en esta versión del provider. El modelo devuelve un item `function_call` (con `call_id`, `name` y `arguments` como string) y tú respondes con un item `function_call_output` con el mismo `call_id`. No hay campo de error: el error va como texto en `output`.
- **Google**: herramientas en `functionDeclarations` y resultados como `functionResponse`.

El AI SDK también normaliza el motivo de término: el `tool_use` de Anthropic y la respuesta con `function_call` de OpenAI quedan como `tool-calls`. Gracias a eso `conversar()` funciona igual con cualquier `AI_PROVIDER`.

### El id que amarra llamada y resultado
En un mismo paso el modelo puede pedir varias herramientas a la vez, por ejemplo `consultar_stock` para `PLN-GRI-L` y para `PLN-GRI-XL`. Cada petición trae su id (`toolCallId`), y cada resultado tiene que volver con ese mismo id. Anthropic exige además que los `tool_result` vayan justo en el mensaje siguiente al `tool_use`.

Con `generateText` no te preocupas de esto: el AI SDK arma los mensajes. Importa cuando armes historiales a mano (la memoria del módulo 6). Un historial con una llamada sin su resultado es un error típico, y el proveedor lo rechaza.

### Qué ve el modelo (y qué no)
La slide del paso 3 está simplificada. El JSON Schema real de `consultar_stock`, tal como lo genera el AI SDK desde el schema Zod, es:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": { "sku": { "type": "string", "description": "SKU del producto, por ejemplo \"POL-NEG-M\"" } },
  "required": ["sku"],
  "additionalProperties": false
}
```

El modelo no ve `execute`, ni `ProductosService`, ni que los productos están en memoria. Solo nombre, descripción y schema. Esas definiciones viajan en **cada** request del loop, así que también cuestan tokens de entrada.

### Por qué tool calling y no otra cosa
- **Pegar el catálogo en el prompt:** funciona con 7 productos, no con 7.000. Cada pregunta pagaría el catálogo completo y el stock quedaría desactualizado.
- **Structured output + código** (el `/asistente/buscar` del módulo 3): una sola llamada, predecible. Pero el flujo lo decides tú: extraer filtros y buscar. No sirve si la pregunta pide encadenar consultas.
- **Tool calling:** el modelo decide qué consultar y en qué orden. Es más flexible, pero cuesta más llamadas y es menos predecible. Por eso vienen los límites (4.6) y los permisos (4.7).

### Errores típicos
- **El modelo responde "no tengo acceso al catálogo".** Estás llamando a `/asistente/preguntar`, que usa `INSTRUCCIONES` sin herramientas. O las herramientas no llegaron al modelo: en un test, revisa `doGenerateCalls[0].tools`.
- **El modelo inventa un dato en vez de consultar.** Pasa si las instrucciones no le exigen usar las herramientas. Por eso `INSTRUCCIONES_CHAT` dice "nunca inventes ni supongas".

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
- https://developers.openai.com/api/docs/guides/function-calling
