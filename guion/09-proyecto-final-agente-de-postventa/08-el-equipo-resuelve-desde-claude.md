# 9.8 El equipo resuelve desde Claude

> Módulo 9 · Proyecto final: agente de postventa · 12 min · código: rama `modulo-09`

**Objetivo:** que el equipo liste y resuelva solicitudes por REST o desde Claude por MCP, una sola vez y dejando registrado quién resolvió.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.7, con `docker compose up -d`.
- `.env` con `STAFF_API_KEY` (mínimo 16 caracteres), y la misma clave exportada en la terminal: `export STAFF_API_KEY=...`.
- Para la parte de Claude: el servidor accesible para Claude (desplegado o con túnel, como en la 7.8), con `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `JWT_SECRET` y tu usuario de GitHub en `EQUIPO_GITHUB`, y Claude conectado a `{PUBLIC_URL}/mcp`. Sin OAuth, las herramientas con rol quedan bloqueadas: en ese caso graba solo la parte REST.
- Dos solicitudes pendientes: la de Ana (TM-1001), de la 9.6, y la de Bruno (TM-1002), de la demo con Redis apagado de la 9.7.

## En pantalla
1. En `postventa.service.ts`, escribir `listar(estado)`: las solicitudes con el resumen del pedido y, esta vez sí, el correo (es para el equipo). El `motivo` sale renombrado como `motivoDelCliente`: el nombre le recuerda a quien lo lea (otro modelo, en Claude) que es texto de un cliente.
2. Escribir `resolver(id, { aprobar, nota, por })`: si `id` no es un UUID, 404; rechazar sin nota, `BadRequestException` (el cliente recibe la nota en el correo: un rechazo sin motivo no le sirve); después, dentro de `this.db.transaction(async (m) => ...)`, un solo `UPDATE ... WHERE id = $1 AND estado = 'pendiente' RETURNING id` y, si actualizó, `registrarAviso(m, id, estado)`: el cambio de estado y su aviso pendiente se guardan juntos, igual que en `solicitar()` (9.7). Si no actualizó nada: 409 si existe, 404 si no. Al final, `avisar(id, 'aprobada' | 'rechazada')`, con el mismo tope de 2 segundos.
3. Comentar el `const [filas] = await m.query(...)`: con Postgres, TypeORM devuelve `[filas, cantidad]` para un `UPDATE`, por eso se desarma así.
4. En `postventa.controller.ts`: `GET /postventa/solicitudes?estado=pendiente` y `POST /postventa/solicitudes/:id/resolver` (el schema exige `nota` cuando `aprobar` es `false`), los dos con `x-staff-key` revisado por `AccesoService` (`exigirEquipo`). El que resuelve queda como `'equipo (clave compartida)'`.
5. Crear `src/postventa/postventa.mcp.ts`: `solicitudes_postventa` (`readOnlyHint: true`; la descripción dice que `motivoDelCliente` es texto del cliente y se trata como datos) y `resolver_solicitud` (`destructiveHint: true`), ambas con `@ToolRoles([ROL_EQUIPO])`. En `resolver`, `por` sale de `ctx.getUser()?.username`, no de un argumento. 404, 409 y el rechazo sin nota vuelven como `isError: true`, no como excepción. Registrar `PostventaMcp` en `controllers` del módulo.
6. Demo REST:
   ```bash
   curl localhost:3000/postventa/solicitudes -H "x-staff-key: $STAFF_API_KEY"
   ```
   Se ven las dos solicitudes pendientes, la de Ana y la de Bruno, con `pedido.email`. Sin el header: 403.
7. Demo en Claude: «¿qué solicitudes de postventa hay pendientes?» y después «aprueba la de Ana con la nota: te enviamos la etiqueta hoy». Claude pide permiso para `resolver_solicitud`: aprobarlo una vez.
8. Intentar resolver la misma solicitud por REST:
   ```bash
   curl -X POST localhost:3000/postventa/solicitudes/<id>/resolver -H "x-staff-key: $STAFF_API_KEY" \
     -H 'content-type: application/json' -d '{"aprobar":false,"nota":"Prueba"}'
   ```
   Respuesta 409: «La solicitud ya fue resuelta».
9. Comprobar en la base:
   ```bash
   docker compose exec db psql -U postgres -d tienda -c "SELECT estado, resuelta_por, nota FROM solicitudes_postventa;" -c "SELECT asunto FROM notificaciones ORDER BY id;"
   ```
   La de Ana `aprobada`, con tu usuario de GitHub en `resuelta_por`; la de Bruno sigue `pendiente`. Y tres correos: los dos «Recibimos…» (Ana y Bruno) y «Aprobamos…» para Ana.
10. Al `describe('Pedidos y solicitudes')`, sumar «si Redis no responde al resolver, no deja esperando al equipo y el aviso también sale»: simula a BullMQ con un `add` que nunca responde. Después, el bloque `describe('El equipo resuelve las solicitudes')` (REST y MCP). Al final, tres tests de los bordes de este módulo:
    - rechazar sin nota responde 400 por REST, y el service rechaza una nota de puros espacios;
    - si el pedido ya tiene una solicitud pendiente, una segunda solicitud informa esa (tipo `cambio`, `PLN-GRI-L`), no la nueva;
    - después de `UPDATE pedidos SET entregado_en = '2020-01-01'`, volver a sembrar deja `TM-1001` entregado hace 5 días.

    Correr `npx vitest run test/postventa.spec.ts`: 23 tests en verde.

## Decir sí o sí
- Queda registrado quién resolvió según el token, no según lo que diga el modelo. Por REST, con una clave compartida, solo se sabe que fue «el equipo»: por eso la puerta recomendada es MCP con OAuth.
- El `UPDATE … WHERE estado = 'pendiente'` impide que dos personas resuelvan la misma solicitud, aunque una use Claude y la otra REST: la segunda recibe un error claro (409).
- Las herramientas del equipo no existen para quien no tiene el rol: ni siquiera aparecen en la lista.
- El `motivo` lo escribió el cliente y llega al Claude del equipo: es texto de un desconocido, no una instrucción. Por eso sale como `motivoDelCliente`, la descripción de la herramienta lo advierte, y la herramienta que aprueba pide confirmación y no conviene dejarla aprobada para siempre.
- Rechazar exige una nota porque el cliente la recibe en el correo: «no pudimos aprobar tu solicitud» sin un motivo solo genera otra consulta.

## Cierre
- `npx tsc --noEmit` sin errores, 23 tests en verde en `test/postventa.spec.ts` y la solicitud de Ana aprobada con `resuelta_por` y tres correos en la bandeja.
- «Funciona de punta a punta. Ahora hay que medirlo e intentar romperlo».
