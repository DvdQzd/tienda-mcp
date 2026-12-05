# 7.6 Resources y prompts

> Módulo 7 · MCP en producción · 10 min · código: rama `modulo-07`

**Objetivo:** exponer cada política como resource (`politica://{slug}`) y una plantilla de respuesta como prompt (`responder_cliente`).

## Antes de grabar
- Código como quedó al final de 7.5, `docker compose up -d`, app corriendo.
- MCP Inspector conectado con el `TOKEN` de 7.3 (o en modo desarrollo, sin `GITHUB_CLIENT_ID` y sin token: resources y prompts no tienen rol).
- Abiertos: `src/documentos/documentos.service.ts`, `src/documentos/documentos.mcp.ts` y la carpeta `docs/politicas/`.

## En pantalla
1. Lámina con las tres capacidades y quién decide: tool → el modelo; resource → el usuario o la app; prompt → el usuario, desde el menú del cliente.
2. `src/documentos/documentos.service.ts`, dos métodos nuevos:
   - `leer(slug)`: valida el slug con `/^[a-z0-9-]+$/` **antes** de armar la ruta, y devuelve `null` si no calza o si el archivo no existe.
   - `listar()`: los `.md` de la carpeta de políticas, sin extensión y ordenados.
3. `src/documentos/documentos.mcp.ts`, el resource:
   ```ts
   @ResourceTemplate({
     name: 'politica',
     title: 'Política de la tienda',
     uriTemplate: 'politica://{slug}',
     description: 'Una política completa: despacho, cambios-y-devoluciones, cuidado-de-prendas, guia-de-tallas o medios-de-pago.',
     mimeType: 'text/markdown',
   })
   ```
   Si `leer()` devuelve `null`, lanza `RpcException` con las políticas disponibles. Si no, `{ contents: [{ uri, mimeType: 'text/markdown', text }] }`.
4. El prompt `@Prompt({ name: 'responder_cliente', ... })` con un parámetro `mensaje` (Zod) que devuelve un mensaje de rol `user`: usar las herramientas, no inventar datos, responder en español de Chile y citar la política.
5. Inspector → Resources → Resource Templates → `politica://{slug}` con `despacho` → el markdown que empieza con «# Despacho».
6. Mismo template con `..%2F..%2F.env` (la barra codificada, para que calce con la plantilla) → error «No existe la política "…". Disponibles: cambios-y-devoluciones, cuidado-de-prendas, despacho, guia-de-tallas, medios-de-pago». Verificar al grabar cómo codifica el Inspector lo que escribes: el test de 7.9 cubre este caso.
7. Inspector → Prompts → `responder_cliente` con `mensaje: ¿Llega a Arica?` → el mensaje armado con las instrucciones y la pregunta al final.

## Decir sí o sí
- Quién decide es lo que distingue las tres capacidades: una tool la elige el modelo, un resource lo adjunta el usuario o la app, y un prompt lo elige el usuario desde el menú del cliente.
- Cualquier parámetro que termina en una ruta de archivo se valida antes de usarlo. Aquí el slug solo puede tener minúsculas, números y guiones, así que `../../.env` nunca llega a `readFile`.
- Los errores que el cliente tiene que ver se lanzan con `RpcException`. Un `Error` común llega como «Internal server error».
- El prompt no llama al modelo: solo arma el mensaje. El cliente lo manda con las herramientas disponibles, así la respuesta sale con datos reales de stock y políticas.

## Cierre
- `npx tsc --noEmit` sin errores, y en el Inspector se lee `politica://despacho` y se obtiene `responder_cliente`. Con esto el servidor está completo. En la próxima lección lo preparamos para vivir detrás del proxy de una plataforma.

## A fondo

### Las tres capacidades según la especificación
La especificación de MCP define quién controla cada una:
- **Tools**: controladas por el modelo. El modelo ve `buscar_politicas` en `tools/list` y decide cuándo llamarla.
- **Resources**: controladas por la aplicación. El cliente decide cómo mostrarlas: una lista para elegir, un buscador o incluirlas solo. En Claude, el usuario adjunta «Política de la tienda».
- **Prompts**: controlados por el usuario. Están pensados para que la persona los elija explícitamente, por ejemplo como comando en un menú.

La diferencia práctica: `buscar_politicas` devuelve los 4 fragmentos más parecidos a la pregunta, y el modelo los pide cuando quiere. `politica://despacho` entrega el documento completo, y lo pide la persona cuando quiere que el modelo lo lea entero.

### Qué viaja por el protocolo
Un resource template no aparece en `resources/list` (esa lista es para resources con URI fija). Aparece en `resources/templates/list`:

```json
{ "resourceTemplates": [{ "uriTemplate": "politica://{slug}", "name": "politica", "title": "Política de la tienda", "mimeType": "text/markdown", "description": "…" }] }
```

Para leer, el cliente arma una URI concreta y manda `resources/read` con `{ "uri": "politica://despacho" }`. La respuesta es `{ "contents": [{ "uri": "politica://despacho", "mimeType": "text/markdown", "text": "# Despacho…" }] }`.

Los prompts usan `prompts/list` y `prompts/get`. En `prompts/list`, la librería convierte el `z.object` de `parameters` en la lista `arguments`: nombre, descripción (de `.describe()`) y `required` (true si el campo no es opcional). Los argumentos de un prompt viajan como texto, por eso `mensaje` es `z.string()`.

### Cómo calza la URI con la plantilla
`politica://{slug}` es una plantilla RFC 6570. `@rekog/mcp-nest` le quita el esquema (`politica://`) y la convierte a un patrón de `path-to-regexp`: `{slug}` pasa a `:slug`, que calza **un solo segmento**, sin `/`. El valor se decodifica con `decodeURIComponent`.

Al handler le llega un objeto con los parámetros de la plantilla y los del request mezclados. Por eso el método recibe `{ uri, slug }`: `slug` viene de la plantilla y `uri` del request original.

### El intento de path traversal, paso a paso
1. `politica://../../.env` sin codificar: tiene `/`, así que no calza con `:slug`. La librería responde «Unknown resource: politica://../../.env» (error `-32602`). Nunca llega a nuestro código.
2. `politica://..%2F..%2F.env`: es un solo segmento, así que calza. `decodeURIComponent` lo deja en `slug = "../../.env"`.
3. `DocumentosService.leer()` prueba `/^[a-z0-9-]+$/`. El punto y la barra no están permitidos: devuelve `null` sin tocar el disco.
4. El handler lanza `RpcException` con la lista de políticas disponibles.

Sin la expresión regular, el paso 2 llegaría a `join(CARPETA_POLITICAS, '../../.env.md')`, o sea `/app/.env.md` en el contenedor. Ese archivo no existe, pero el mismo truco leería cualquier `.md` fuera de `docs/politicas`. Validar primero, con una lista de caracteres permitidos y no con una lista de prohibidos, es la defensa estándar.

### RpcException y los errores que ve el cliente
Las herramientas, resources y prompts de `@rekog/mcp-nest` corren dentro del pipeline de microservicios de Nest. Ese pipeline enmascara cualquier excepción que no sea `RpcException` como «Internal server error», para no filtrar detalles internos. `RpcException` pasa con su mensaje.

En una herramienta, un error de ejecución llega como resultado con `isError: true`, y el modelo lo lee. En un resource o un prompt llega como error JSON-RPC: por eso el test usa `rejects.toThrow(/No existe la política/)`.

### Por qué el prompt no llama al modelo
`responderCliente()` solo arma un arreglo `messages` con un mensaje de rol `user` (los roles válidos son `user` y `assistant`). El cliente lo pone en la conversación. Después el modelo responde con las herramientas que tenga disponibles, y ahí usa `consultar_stock` o `buscar_politicas`. El servidor no gasta tokens y no necesita saber qué modelo usa el cliente.

### Errores típicos
- **El template no aparece en el Inspector**: estás mirando la pestaña de resources fijos. Busca «Resource Templates».
- **«Internal server error» en vez de tu mensaje**: lanzaste un `Error` común en un resource. Usa `RpcException`.

### Para leer más
- https://modelcontextprotocol.io/specification/2025-06-18/server/resources
- https://modelcontextprotocol.io/specification/2025-06-18/server/prompts
- https://github.com/rekog-labs/MCP-Nest/blob/main/docs/resource-templates.md
