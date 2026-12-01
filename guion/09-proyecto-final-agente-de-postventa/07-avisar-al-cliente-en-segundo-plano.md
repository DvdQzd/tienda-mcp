# 9.7 Avisar al cliente en segundo plano

> Módulo 9 · Proyecto final: agente de postventa · 14 min · código: rama `modulo-09`

**Objetivo:** procesar la cola `notificaciones` con plantillas fijas, y garantizar que un aviso nunca se duplique y nunca se pierda, aunque Redis falle.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.6, con `docker compose up -d`.
- La solicitud de Ana (TM-1001) creada en la 9.6 y su aviso todavía en la cola. Si borraste las solicitudes después de la 9.6, créala de nuevo con el chat (requiere un proveedor real).
- Abiertos: `src/postventa/postventa.service.ts` (métodos `solicitar` y `avisar`) y una terminal con `psql`.

## En pantalla
1. Crear `src/postventa/procesador-notificaciones.ts` con `@Processor(COLA_NOTIFICACIONES, { concurrency: 4 })`.
2. `PLANTILLAS`: una función por evento (`creada`, `aprobada`, `rechazada`) que arma asunto y cuerpo con el tipo, el pedido, los SKUs y la nota del equipo. El tipo pasa por `TIPO` (`{ cambio: 'cambio', devolucion: 'devolución' }`): el valor del enum no lleva tilde, el correo sí.
3. `enviar()`: un `SELECT` con `JOIN pedidos` para sacar el correo; si la solicitud ya no existe, no hace nada. Después el `INSERT INTO notificaciones ... ON CONFLICT (referencia) DO NOTHING RETURNING id`, con `referencia = ${solicitudId}-${evento}`.
4. `@OnWorkerEvent('failed')`: un log con el intento.
5. Registrar `ProcesadorNotificaciones` en `providers` del módulo.
6. Reiniciar la app y mostrar que el aviso que estaba esperando desde la 9.6 sale solo:
   ```bash
   docker compose exec db psql -U postgres -d tienda -c "SELECT email, asunto, referencia FROM notificaciones;"
   ```
   Una fila: `ana@example.com`, «Recibimos tu solicitud de devolución (pedido TM-1001)».
7. La pregunta incómoda: la solicitud se guarda en Postgres y después se encola el aviso en Redis. ¿Qué pasa si Redis falla justo entre medio? Con la configuración que exige BullMQ (`maxRetriesPerRequest: null`), el `add` no falla: espera a que Redis vuelva, y el request queda colgado. Y si el proceso muere mientras espera, el aviso se pierde.
8. La bandeja de pendientes (el patrón *outbox*):
   - Migración `1764540000007-avisos-pendientes.ts`: tabla `avisos_pendientes` con `referencia` como llave, `solicitud_id` (con `ON DELETE CASCADE`), `evento` y `creado_en`. Registrarla en `opciones.ts` y sumarla al `TRUNCATE` de `test/helpers.ts`.
   - En el constructor, `@InjectDataSource() private readonly db: DataSource` (de `@nestjs/typeorm` y `typeorm`).
   - `solicitar()` pasa a `this.db.transaction(async (m) => ...)`: la solicitud y `registrarAviso(m, id, 'creada')` se guardan juntas, o no se guarda ninguna. `registrarAviso()` es un `INSERT INTO avisos_pendientes ... ON CONFLICT DO NOTHING` con el `EntityManager` de la transacción.
   - El `add` de la cola sale de `avisar()` a un método propio, `encolar()` (el relevo también lo usa). `avisar()` espera a `encolar()` como máximo 2 segundos (`Promise.race`, `ESPERA_COLA_MS`). Si no alcanza, deja un log y **no** lanza el error: la solicitud ya quedó guardada, y un 500 haría creer que no.
   - En `enviar()`, el `INSERT` en `notificaciones` y el `DELETE FROM avisos_pendientes` van en la misma transacción.
   - `reencolarPendientes()`, el relevo: por cada aviso pendiente, si el job no existe lo encola y si falló sus 3 intentos lo reintenta. `onApplicationBootstrap()` lo corre al arrancar y cada minuto con un `setInterval` (con `unref()`), sin lanzar una corrida encima de otra que sigue esperando a Redis (la bandera `relevando`). `onModuleDestroy()` limpia el intervalo con `clearInterval`.
9. Demo con Redis apagado: `docker compose stop redis`, y en otra terminal un `POST /postventa/chat` que cree una solicitud nueva (proveedor real). TM-1001 ya tiene la de Ana pendiente, así que con otro pedido: «Quiero cambiar el polerón azul del pedido TM-1002 por talla L, mi correo es bruno@example.com». Responde a los ~2 segundos; en el log aparece «No se pudo encolar el aviso …; queda pendiente», y en `psql`, `SELECT evento FROM avisos_pendientes` muestra una fila. `docker compose start redis`, esperar hasta un minuto (o reiniciar la app) y el correo aparece en `notificaciones` mientras `avisos_pendientes` queda vacía.
10. Agregar al `describe('Pedidos y solicitudes')` los tests «crea la solicitud pendiente, no duplica y deja el correo en la bandeja de salida», «enviar el mismo aviso dos veces deja un solo correo», y «si Redis falla al encolar, la solicitud se crea igual y el aviso sale con el relevo». Correr `npx vitest run test/postventa.spec.ts`: 17 tests en verde.

## Decir sí o sí
- No todo necesita IA: un aviso de estado con plantilla es más barato, más rápido y no inventa nada. Lo único libre es la nota que escribe el equipo.
- El correo no se duplica por dos lados: un `jobId` fijo por solicitud y evento en BullMQ (si se encola dos veces, el segundo se ignora), y una referencia única en la tabla por si el worker reintenta después de guardar.
- La cola desacopla: el cliente recibe la respuesta del chat de inmediato, y si el envío falla se reintenta 3 veces sin que nadie espere.
- Guardar en la base y avisar por otro sistema son dos escrituras: sin una transacción que las una, algún día una falla y la otra no. La bandeja de pendientes es la forma estándar de unirlas: el aviso se anota en la misma transacción que el cambio, y un relevo se encarga de que salga. Cuesta una tabla y un `setInterval`.
- Con Redis caído, BullMQ no falla: espera. Por eso el tope de 2 segundos: el cliente y el equipo no tienen por qué esperar a la cola de correos.
- La tabla `notificaciones` es una bandeja de salida. Con un proveedor de correo real no basta con cambiar el `INSERT` por el envío: hay que guardar si se envió o no, o usar la llave de idempotencia del proveedor, para que un reintento no se salte ni repita el correo.

## Cierre
- `npx tsc --noEmit` sin errores, 17 tests en verde, los correos de Ana y de Bruno en la tabla `notificaciones` y `avisos_pendientes` vacía.
- «El cliente ya sabe que recibimos su solicitud. Ahora alguien del equipo tiene que resolverla».
