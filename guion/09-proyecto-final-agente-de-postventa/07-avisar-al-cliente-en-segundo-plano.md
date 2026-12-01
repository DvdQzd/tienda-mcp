# 9.7 Avisar al cliente en segundo plano

> Módulo 9 · Proyecto final: agente de postventa · 8 min · código: rama `modulo-09`

**Objetivo:** procesar la cola `notificaciones` con plantillas fijas y garantizar que un aviso nunca se duplique.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.6, con `docker compose up -d`.
- La solicitud de Ana (TM-1001) creada en la 9.6 y su aviso todavía en la cola. Si reiniciaste los pedidos, crea otra con el chat (requiere un proveedor real).
- Abiertos: `src/postventa/postventa.service.ts` (método `avisar`) y una terminal con `psql`.

## En pantalla
1. Crear `src/postventa/procesador-notificaciones.ts` con `@Processor(COLA_NOTIFICACIONES, { concurrency: 4 })`.
2. `PLANTILLAS`: una función por evento (`creada`, `aprobada`, `rechazada`) que arma asunto y cuerpo con el tipo, el pedido, los SKUs y la nota del equipo.
3. `enviar()`: un `SELECT` con `JOIN pedidos` para sacar el correo; si la solicitud ya no existe, no hace nada. Después el `INSERT INTO notificaciones ... ON CONFLICT (referencia) DO NOTHING RETURNING id`, con `referencia = ${solicitudId}-${evento}`.
4. `@OnWorkerEvent('failed')`: un log con el intento.
5. Registrar `ProcesadorNotificaciones` en `providers` del módulo.
6. Reiniciar la app y mostrar que el aviso que estaba esperando desde la 9.6 sale solo:
   ```bash
   docker compose exec db psql -U postgres -d tienda -c "SELECT email, asunto, referencia FROM notificaciones;"
   ```
   Una fila: `ana@example.com`, «Recibimos tu solicitud de devolucion (pedido TM-1001)». «devolucion» sale sin tilde porque la plantilla usa el valor del enum tal cual (si ya se arregló en `main`, saldrá con tilde).
7. Agregar al `describe('Pedidos y solicitudes')` los tests «crea la solicitud pendiente, no duplica y deja el correo en la bandeja de salida» y «enviar el mismo aviso dos veces deja un solo correo». Correr `npx vitest run test/postventa.spec.ts`: 16 tests en verde.

## Decir sí o sí
- No todo necesita IA: un aviso de estado con plantilla es más barato, más rápido y no inventa nada. Lo único libre es la nota que escribe el equipo.
- El correo no se duplica por dos lados: un `jobId` fijo por solicitud y evento en BullMQ (si se encola dos veces, el segundo se ignora), y una referencia única en la tabla por si el worker reintenta después de guardar.
- La cola desacopla: el cliente recibe la respuesta del chat de inmediato, y si el envío falla se reintenta 3 veces sin que nadie espere.
- La tabla `notificaciones` es una bandeja de salida. Con un proveedor de correo real no basta con cambiar el `INSERT` por el envío: hay que guardar si se envió o no, o usar la llave de idempotencia del proveedor, para que un reintento no se salte ni repita el correo.

## Cierre
- `npx tsc --noEmit` sin errores, 16 tests en verde y el correo de Ana en la tabla `notificaciones`.
- «El cliente ya sabe que recibimos su solicitud. Ahora alguien del equipo tiene que resolverla».
