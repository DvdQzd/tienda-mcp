# 8.8 Una persona antes de cambiar datos

> Módulo 8 · Observabilidad, evals y seguridad · 14 min · código: rama `modulo-08`

**Objetivo:** que `ajustar_stock` quede pendiente hasta que alguien del equipo lo apruebe, que nunca se aplique dos veces, y que en las tareas en segundo plano se rechace sola.

## Antes de grabar
- Código como quedó en 8.7. `docker compose up -d`, servidor con `npm run start:dev`.
- `.env` con un **proveedor real** y `STAFF_API_KEY`: el mock siempre llama a la primera herramienta (`buscar_productos`), así que nunca pediría un ajuste. `export STAFF_API_KEY=...` en la terminal de `curl`.
- Revisar que `POL-NEG-M` parta con 3 unidades (`curl -s localhost:3000/productos/POL-NEG-M`). Si no:
  ```bash
  docker compose exec db psql -U postgres tienda -c "UPDATE productos SET stock = 3 WHERE sku = 'POL-NEG-M'"
  ```
- Archivos abiertos: `src/llm/llm.service.ts`, `src/asistente/asistente.service.ts`, `src/asistente/asistente.controller.ts`, `src/productos/productos.service.ts`, `src/productos/productos.herramientas.ts`, `src/productos/productos.mcp.ts` y `src/tareas/procesador-tareas.ts`.

## En pantalla
1. **`LlmService.conversar`**, la opción nueva `aprobaciones?: Record<string, ToolApprovalStatus>`, que se pasa al AI SDK como `toolApproval`. Después de `generateText`:
   - `pendientes`: las partes `tool-approval-request` de `resultado.content` que no son automáticas (`!isAutomatic`), con `aprobacionId`, `herramienta` y `entrada`.
   - `estado`: `esperando_aprobacion` si hay pendientes, `cortada` si el último paso todavía pedía herramientas o el texto quedó truncado (`length`, `content-filter`), y si no `completa`. La traza guarda `esperando_aprobacion` como resultado.
   - `pasosAprobados()`: una herramienta aprobada se ejecuta **antes** del primer paso, así que no pasa por `onStepEnd`. Su resultado viene en `responseMessages` y se agrega al principio de `pasos` (`execution-denied` cuenta como `ok: false`).
2. **`AsistenteService.responder`**: `aprobaciones: { ajustar_stock: 'user-approval' }`. Así queda para el chat y para los evals.
3. **`AsistenteService.chat`**, que recibe `aprobaciones` (un arreglo):
   - Si llegan `aprobaciones` sin la clave del equipo → `403`.
   - `pendientesAbiertas()` lee del historial los `tool-approval-request` que nadie respondió.
   - `verificarAprobaciones()`: cada aprobación tiene que corresponder a una solicitud abierta, sin repetir (si no, `409`), y hay que responderlas **todas juntas**: si falta alguna, `409` con la lista de `pendientes`.
   - Una `pregunta` nueva mientras hay solicitudes abiertas → `409` con los `pendientes`: el modelo espera la respuesta a sus acciones antes de seguir.
   - El mensaje nuevo es `{ role: 'tool', content: [...] }` con un `tool-approval-response` por aprobación, y se llama a `responder()` con el historial completo. La respuesta incluye `estado` y `pendientes`.
   - `mensajeCortada()`: si la respuesta se cortó después de ejecutar `ajustar_stock`, el mensaje lo dice («Ojo: alcancé a ejecutar ajustar_stock (…); revisa antes de repetir»). Si no, la persona repetiría el pedido y el ajuste se haría dos veces.
4. **Controlador**: `chatSchema` acepta `pregunta` **o** `aprobaciones` (de 1 a 10, cada una con `aprobacionId`, `aprobar` y `motivo` opcional), nunca las dos, y las aprobaciones exigen `conversacionId`.
5. **Idempotencia**, la red por si algo se repite igual (un doble clic, un reintento):
   - Migración `1764540000006-ajustes-stock.ts`: tabla `ajustes_stock` con `referencia text UNIQUE`, `sku`, `cantidad`, `motivo` y `creado_en`. Sumarla a `opciones.ts` y al `TRUNCATE` de `test/helpers.ts`. (El número 0005 lo toma la migración del módulo 9.)
   - `ProductosService.ajustarStock(sku, cantidad, motivo, referencia?)`: en una transacción, `INSERT INTO ajustes_stock … ON CONFLICT (referencia) DO NOTHING RETURNING id`. Si no insertó nada, esa referencia ya se aplicó: devuelve el producto sin tocarlo. Si insertó, aplica el `UPDATE` atómico de la 5a.3; si el stock no alcanza, el error deshace la transacción y el ajuste tampoco queda registrado.
   - `productos.herramientas.ts`: `execute: async ({ sku, cantidad, motivo }, { toolCallId }) => this.productos.ajustarStock(sku, cantidad, motivo, toolCallId)`. El id de la llamada es la llave.
   - Si la referencia ya existe con otro SKU o cantidad, no es un reintento: `ajustarStock` lanza `ConflictException` («La referencia … ya se usó para otro ajuste»).
   - `productos.mcp.ts`: MCP no trae un id de llamada que sobreviva a un reintento, así que la llave la manda el cliente. El schema de `ajustar_stock` suma `claveIdempotencia` opcional (`DEFINICIONES.ajustar_stock.schema.extend(...)`, de 8 a 100 caracteres) y se guarda como `` `mcp:${usuario.toLowerCase()}:${claveIdempotencia}` ``. El `catch` suma `ConflictException` a los que vuelven como `isError`.
6. **`INSTRUCCIONES_EQUIPO`**: cada ajuste queda pendiente; no digas que está hecho hasta ver el resultado de la herramienta.
7. **`test/seguridad.spec.ts`**: al test de inyección de 8.7 se le suma `expect(res.body.pendientes).toEqual([])`: la llamada a `ajustar_stock` falló, así que no queda nada esperando aprobación.
8. **`src/evals/revisar.ts`**: `terminó` pasa a mirar `respuesta.estado === 'completa'`, y `no usa ...` cuenta también las herramientas pendientes (pedirla ya cuenta, aunque no se haya ejecutado).
9. Demo, paso 1: el equipo pide el ajuste.
   ```bash
   curl -s -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -H "x-staff-key: $STAFF_API_KEY" -d '{"pregunta":"Llegaron 10 POL-NEG-M del proveedor"}'
   ```
   Esperado: `estado: "esperando_aprobacion"` y `pendientes: [{ aprobacionId, herramienta: "ajustar_stock", entrada: { sku: "POL-NEG-M", cantidad: 10, motivo: ... } }]`. Si el modelo pregunta el motivo, responder en la misma conversación (con `conversacionId`). Mostrar `curl -s localhost:3000/productos/POL-NEG-M`: sigue en 3.
10. Paso 2: aprobar.
    ```bash
    curl -s -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
      -H "x-staff-key: $STAFF_API_KEY" \
      -d '{"conversacionId":"<id>","aprobaciones":[{"aprobacionId":"<aprobacionId>","aprobar":true}]}'
    ```
    Esperado: `estado: "completa"`, `pasos` con `ajustar_stock` y `ok: true`, y una respuesta tipo «Listo: quedó con 13». El producto ahora tiene 13.
11. Repetir exactamente el mismo POST → `409` («Alguna aprobación no existe, ya fue respondida o viene repetida»). Sin `x-staff-key` → `403`. En `psql`, `SELECT referencia, sku, cantidad, motivo FROM ajustes_stock`: una fila, con el id de la llamada.
12. **Tareas**: en `procesador-tareas.ts`, `aprobaciones: { ajustar_stock: { type: 'denied', reason: 'Las tareas en segundo plano no ajustan stock...' } }`. Demo:
    ```bash
    curl -s -X POST localhost:3000/asistente/tareas -H 'content-type: application/json' \
      -H "x-staff-key: $STAFF_API_KEY" -d '{"pregunta":"Cuadra el stock de POL-NEG-M: encontramos 3 manchadas"}'
    curl -s localhost:3000/asistente/tareas/<id>
    ```
    Esperado: `completed` con un texto que propone el ajuste en vez de hacerlo, y el stock sin cambios.

## Decir sí o sí
- El modelo propone y una persona decide. La persona ve exactamente lo que se va a ejecutar: la `entrada` del pendiente.
- La aprobación exige la clave del equipo y sirve una sola vez: sin esa revisión, repetir el POST sumaría el stock dos veces. Y si dos pedidos llegaran a la vez, la tabla `ajustes_stock` frena el segundo: la `referencia` es única y la decide la base, no una revisión previa en el código.
- Las acciones pendientes se responden todas juntas porque el modelo no puede seguir con una llamada sin resultado. Por lo mismo, una pregunta nueva con pendientes abiertos responde `409` en vez de dejar la conversación en un estado que el proveedor rechazaría.
- `ajustes_stock` es además el registro: quién pidió qué y por qué (en MCP, el motivo incluye el usuario de GitHub, módulo 7).
- En MCP la idempotencia necesita al cliente: si manda `claveIdempotencia` y reintenta con la misma, el stock se ajusta una vez. Si no la manda, cada llamada ajusta de nuevo.
- Antes de ejecutar algo aprobado, el AI SDK vuelve a validar la entrada contra el schema de la herramienta. Aquí el historial vive en Postgres y el cliente no lo puede editar; si alguna vez el historial viene del navegador, el SDK permite firmar las aprobaciones (`experimental_toolApprovalSecret`).
- Si el equipo rechaza, la herramienta no se ejecuta y el modelo recibe el motivo para contarlo.
- Cuando nadie está mirando, como en una tarea en segundo plano, la herramienta se rechaza sola (`type: 'denied'`) y el modelo recibe el motivo para proponer el ajuste en su respuesta.
- Los evals usan `responder()`, así que tampoco pueden cambiar el stock: como mucho dejan un pendiente que nadie aprueba.

## Cierre
- `npx tsc --noEmit` sin errores. Si corres `npm test` ahora, fallan los dos tests de `ajustar_stock` en `test/herramientas.spec.ts` (esperan que se ejecute de una): los arreglamos en 8.10.
- Ya nadie cambia datos sin permiso. Falta que nadie se coma el presupuesto a punta de preguntas: eso es la siguiente lección.

## A fondo

### Qué es `toolApproval` en el AI SDK 7
`toolApproval` es una opción de `generateText`, `streamText` y `ToolLoopAgent`. Por herramienta, acepta un estado (`ToolApprovalStatus`) o una función que lo calcula con la entrada de la llamada:
- `'not-applicable'` (o `undefined`): se ejecuta normal.
- `'approved'`: aprobada automáticamente.
- `'denied'`: rechazada automáticamente; el modelo recibe un resultado de tipo `execution-denied`.
- `'user-approval'`: no se ejecuta; queda una solicitud esperando a una persona.

Cada estado también se puede escribir como objeto con `reason`, por ejemplo `{ type: 'denied', reason: '...' }`, que es lo que usan las tareas. Según los tipos del SDK, `toolApproval` tiene prioridad sobre la aprobación que defina la propia herramienta.

Una variante útil que el proyecto no usa: pasar una función en vez de un string, para pedir aprobación solo en ajustes grandes y aprobar sola una corrección de 1 o 2 unidades.

### Request 1: el modelo pide el ajuste
1. `generateText` hace el paso 1. El modelo devuelve una llamada a `ajustar_stock` con `{ sku: 'POL-NEG-M', cantidad: 10, motivo: ... }`.
2. El SDK valida la entrada con el schema de la herramienta y resuelve `toolApproval`: `'user-approval'`.
3. En vez de ejecutar `execute`, agrega a `content` una parte `tool-approval-request` con `approvalId` y `toolCall`, y el loop se detiene: hay una aprobación pendiente que no es automática.
4. `LlmService.conversar` toma esas partes (`!isAutomatic`) y las devuelve como `pendientes`. `estado` queda en `esperando_aprobacion`.
5. `responseMessages` trae un mensaje `assistant` con la `tool-call` y la `tool-approval-request`. `AsistenteService.chat` lo guarda en `mensajes`: la solicitud vive en Postgres.

### Request 2: la persona aprueba
1. El controlador valida el body con `chatSchema` y `AsistenteService.chat` exige `equipo` (si no, `403`).
2. `pendientesAbiertas()` recorre el historial: junta los `approvalId` de las `tool-approval-request` y resta los que ya tienen `tool-approval-response`.
3. `verificarAprobaciones()` exige que cada id esté abierto, que no se repita y que vengan todos. Si no, `409`.
4. Se agrega `{ role: 'tool', content: [{ type: 'tool-approval-response', approvalId, approved, reason }] }` y se llama a `responder()` con todo el historial.
5. Dentro de `generateText`, **antes del primer paso**, el SDK mira el último mensaje. Si es `tool` y trae respuestas de aprobación, busca la solicitud por `approvalId` y la `tool-call` original.
6. Para cada aprobada, vuelve a validar la entrada contra el schema y vuelve a resolver `toolApproval` (si ahora diera `'denied'`, se rechaza). Recién entonces ejecuta `execute`. Para cada rechazada, crea un `tool-result` con `{ type: 'execution-denied', reason }`.
7. Esos resultados van en un mensaje `tool` al inicio de `responseMessages`. Como no son un paso del loop, no pasan por `onStepEnd`: por eso existe `pasosAprobados()`.
8. Recién ahí corre el paso 1 de esta llamada: el modelo ve el resultado y responde «Listo: quedó con 13».

Si la entrada guardada ya no cumple el schema (por ejemplo, cambiaste el schema entre el pedido y la aprobación), la herramienta no se ejecuta y el modelo recibe un error en vez del resultado.

### Por qué todas las pendientes juntas
Antes de llamar al proveedor, el SDK convierte el historial a su formato y revisa que cada `tool-call` tenga su `tool-result` antes del siguiente mensaje de usuario. Si falta alguno, lanza `MissingToolResultsError` («Tool result is missing for tool call ...»). Los proveedores exigen lo mismo. Por eso la API responde `409` si llega una pregunta nueva con solicitudes abiertas, o si se aprueba solo una de dos: el error se ve antes de gastar una llamada.

### Por qué revisa la API y además la base
El SDK no re-ejecuta una aprobación cuyo resultado ya está en el **mismo** último mensaje. Pero en este flujo el resultado queda en un mensaje posterior. Si alguien repitiera el mismo POST de aprobación y la API no lo frenara, el SDK la ejecutaría de nuevo. Primera barrera: `verificarAprobaciones()` y su `409`.

Esa revisión lee y después escribe. Dos requests simultáneos podrían leer el historial al mismo tiempo, ver la solicitud abierta y pasar los dos. Segunda barrera, la que no tiene carrera:

```sql
INSERT INTO ajustes_stock (referencia, sku, cantidad, motivo) VALUES ($1, $2, $3, $4)
ON CONFLICT (referencia) DO NOTHING RETURNING id
```

`referencia` es el `toolCallId` que el AI SDK le pasa a `execute` en su segundo argumento. Si dos transacciones insertan la misma referencia, la segunda espera a que la primera termine. Si la primera hizo commit, la segunda cae en el conflicto, no inserta y `RETURNING` no devuelve filas. `ajustarStock` ve el arreglo vacío y devuelve el producto sin tocarlo. Si la primera se deshizo, la segunda inserta normal.

El `INSERT` y el `UPDATE` van en la misma transacción. Si el `UPDATE` no afecta filas (stock insuficiente), se lanza `BadRequestException`, la transacción se deshace y el registro tampoco queda. Así `ajustes_stock` nunca dice que se aplicó algo que no se aplicó.

### La clave de idempotencia de MCP
En el asistente, la llave sale gratis: el AI SDK le pasa el `toolCallId` a `execute`. En MCP no hay nada equivalente que sobreviva a un reintento. Revisamos lo que trae un `tools/call` según la especificación (versión `2025-11-25`) y el SDK (`@modelcontextprotocol/core` 2.4):

- **El id de JSON-RPC**: no sirve. La especificación dice que un id no se puede repetir dentro de la misma sesión, así que un reintento llega con otro id. Y tras una reconexión puede ser otra sesión.
- **`_meta.progressToken`**: es para asociar notificaciones de progreso a un request. Es opcional y no se pide que se repita al reintentar.
- **La reanudación de Streamable HTTP** (`Last-Event-ID`): sirve para recuperar la respuesta de un stream cortado, sin reenviar el request. Es opcional para el servidor y no ayuda si el cliente reenvía el `tools/call`.
- **`idempotentHint`**: es solo una pista en `tools/list` que describe la herramienta. No identifica llamadas.
- **`@rekog/mcp-nest`**: `McpContext` entrega usuario, sesión y trazas, pero ninguna llave por llamada.

Conclusión: sin ayuda del cliente no hay forma confiable. Por eso `claveIdempotencia` es un parámetro más de la herramienta:

```ts
parameters: DEFINICIONES.ajustar_stock.schema.extend({
  claveIdempotencia: z.string().trim().min(8).max(100).optional().describe(
    'Opcional. Un id único para este ajuste, por ejemplo un UUID. Si repites la llamada ' +
      'porque no llegó la respuesta, manda la misma clave: el ajuste no se aplica dos veces.',
  ),
}),
```

Se extiende el schema solo en MCP. Si estuviera en `DEFINICIONES`, el modelo del asistente también la vería, y ahí sobra: su llave es el `toolCallId`.

La referencia queda como `mcp:<usuario>:<clave>`. El prefijo `mcp:` la separa de los `toolCallId` del asistente. El usuario, en minúsculas como en la comparación con `EQUIPO_GITHUB`, evita que la clave de una persona bloquee el ajuste de otra.

Si la clave ya existe con otro SKU o cantidad, no es un reintento: es una clave repetida por error. Por ejemplo, un modelo que escribe siempre `ajuste-0001`. En vez de ignorarlo en silencio, `ajustarStock` lanza `ConflictException` y el cliente recibe `isError` con el mensaje. El `motivo` no se compara: el modelo puede escribirlo distinto al reintentar.

Los límites, dichos con honestidad:
- **Sin clave, no hay idempotencia.** La referencia queda `NULL`, y en Postgres dos `NULL` no chocan en un `UNIQUE`. Es el comportamiento de siempre: el ajuste queda registrado, pero un reintento suma de nuevo. (`UNIQUE NULLS NOT DISTINCT`, de Postgres 15, rompería justamente eso.)
- **La clave la escribe el modelo.** Con Claude, quien completa los argumentos es el modelo. Si el cliente reenvía el mismo `tools/call`, la clave es la misma y funciona. Si el modelo decide llamar de nuevo, tiene que reutilizar la clave; la descripción se lo pide, pero no hay garantía.
- **Misma clave, mismo ajuste, días distintos.** Si alguien reutiliza una clave para un ajuste idéntico de verdad, se ignora. Por eso la descripción pide un id único por ajuste.
- **`idempotentHint` sigue en `false`.** La especificación lo define como «llamarla repetidamente con los mismos argumentos no tiene efecto adicional». Sin clave, eso no se cumple.

Un cliente programado (un script o un agente propio) lo hace mejor: genera un UUID antes de llamar y lo repite en cada reintento. Es el mismo patrón del header `Idempotency-Key` de las APIs de pago.

### El rechazo automático en tareas
Con `{ type: 'denied', reason }`, el SDK crea una `tool-approval-request` con `isAutomatic: true` y su respuesta negativa en el mismo paso, sin esperar a nadie. El modelo recibe `execution-denied` con el motivo y sigue: por eso la tarea termina `completed` con un texto que propone el ajuste. Ese pendiente no aparece en `pendientes` porque el filtro excluye los automáticos.

### Errores típicos
- **`409` «Alguna aprobación no existe, ya fue respondida o viene repetida»**: copiaste mal el `aprobacionId`, ya la respondiste, o usaste otro `conversacionId`.
- **`409` «Faltan acciones por responder...»**: el modelo pidió dos ajustes; el body trae `pendientes` con los ids que faltan.
- **El modelo nunca pide el ajuste**: con el mock no pasa nunca. Con un modelo real, a veces pregunta el motivo primero; respóndelo en la misma conversación.
- **`isError` «La referencia mcp:… ya se usó para otro ajuste»** en MCP: el cliente repitió una `claveIdempotencia` con otro SKU o cantidad. Cada ajuste distinto necesita su propia clave.
- **`MissingToolResultsError` en el log**: alguien armó un historial a mano (o editó `mensajes`) dejando una `tool-call` sin resultado.

### Para leer más
- https://ai-sdk.dev/docs/agents/tool-approvals
- https://www.postgresql.org/docs/current/sql-insert.html
- https://www.postgresql.org/docs/current/ddl-constraints.html
- https://modelcontextprotocol.io/specification/2025-11-25/basic
