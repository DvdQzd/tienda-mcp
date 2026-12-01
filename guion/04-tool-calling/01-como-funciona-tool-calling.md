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
