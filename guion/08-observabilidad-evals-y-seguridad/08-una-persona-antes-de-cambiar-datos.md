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
- Archivos abiertos: `src/llm/llm.service.ts`, `src/asistente/asistente.service.ts`, `src/asistente/asistente.controller.ts`, `src/productos/productos.service.ts`, `src/productos/productos.herramientas.ts` y `src/tareas/procesador-tareas.ts`.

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
- Antes de ejecutar algo aprobado, el AI SDK vuelve a validar la entrada contra el schema de la herramienta. Aquí el historial vive en Postgres y el cliente no lo puede editar; si alguna vez el historial viene del navegador, el SDK permite firmar las aprobaciones (`experimental_toolApprovalSecret`).
- Si el equipo rechaza, la herramienta no se ejecuta y el modelo recibe el motivo para contarlo.
- Cuando nadie está mirando, como en una tarea en segundo plano, la herramienta se rechaza sola (`type: 'denied'`) y el modelo recibe el motivo para proponer el ajuste en su respuesta.
- Los evals usan `responder()`, así que tampoco pueden cambiar el stock: como mucho dejan un pendiente que nadie aprueba.

## Cierre
- `npx tsc --noEmit` sin errores. Si corres `npm test` ahora, fallan los dos tests de `ajustar_stock` en `test/herramientas.spec.ts` (esperan que se ejecute de una): los arreglamos en 8.10.
- Ya nadie cambia datos sin permiso. Falta que nadie se coma el presupuesto a punta de preguntas: eso es la siguiente lección.
