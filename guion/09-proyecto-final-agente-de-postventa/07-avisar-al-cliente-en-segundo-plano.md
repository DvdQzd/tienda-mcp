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
- La cola desacopla: el cliente recibe la respuesta del chat de inmediato, y si el envío falla se intenta hasta 3 veces en total (el primer intento y dos reintentos) sin que nadie espere.
- Guardar en la base y avisar por otro sistema son dos escrituras: sin una transacción que las una, algún día una falla y la otra no. La bandeja de pendientes es la forma estándar de unirlas: el aviso se anota en la misma transacción que el cambio, y un relevo se encarga de que salga. Cuesta una tabla y un `setInterval`.
- Con Redis caído, BullMQ no falla: espera. Por eso el tope de 2 segundos: el cliente y el equipo no tienen por qué esperar a la cola de correos.
- La tabla `notificaciones` es una bandeja de salida. Con un proveedor de correo real no basta con cambiar el `INSERT` por el envío: hay que guardar si se envió o no, o usar la llave de idempotencia del proveedor, para que un reintento no se salte ni repita el correo.

## Cierre
- `npx tsc --noEmit` sin errores, 17 tests en verde, los correos de Ana y de Bruno en la tabla `notificaciones` y `avisos_pendientes` vacía.
- «El cliente ya sabe que recibimos su solicitud. Ahora alguien del equipo tiene que resolverla».

## A fondo

### El problema: dos escrituras en dos sistemas
Crear una solicitud escribe en dos lugares: una fila en Postgres y un job en Redis. No existe una transacción que abarque los dos. Mira lo que puede pasar con la versión de la 9.5 (guardar y después encolar):

- **Se guarda, pero el proceso muere antes del `add`.** Un deploy, un `kill`, un error de memoria. La solicitud existe y el cliente nunca recibe «Recibimos tu solicitud».
- **Se guarda y Redis no responde.** Con `maxRetriesPerRequest: null` (lo que BullMQ exige en `conexionRedis`) y la cola de comandos offline de ioredis activa (su valor por defecto), el `add` no falla: queda esperando a que Redis vuelva. El request HTTP queda colgado. Si el proceso muere mientras espera, el aviso se pierde.

¿Y al revés, encolar primero y guardar después? Peor: si el `INSERT` falla (por ejemplo, el `23505` de la 9.5), el cliente recibe un correo por una solicitud que no existe. Encolar dentro de la transacción tampoco sirve: el job sale a Redis aunque la transacción termine en `ROLLBACK`.

Este es el problema de la doble escritura (dual write): sin un mecanismo que las una, algún día una escritura funciona y la otra no.

### La solución: el patrón outbox
La idea es convertir dos escrituras en dos sistemas en dos escrituras en **el mismo** sistema, que sí tiene transacciones:

1. En la misma transacción que crea la solicitud, se inserta una fila en `avisos_pendientes` (`registrarAviso`). Postgres garantiza que quedan las dos o ninguna.
2. Después del `COMMIT`, se intenta encolar de inmediato (`avisar`). Es el camino rápido: casi siempre funciona y el correo sale en segundos.
3. Un relevo (`reencolarPendientes`, cada minuto) recorre `avisos_pendientes` y encola lo que haya quedado. Es la red de seguridad.
4. El worker deja el correo en `notificaciones` **y** borra la fila de `avisos_pendientes` en una sola transacción.

`avisos_pendientes` es la bandeja de salida (outbox en inglés). Mientras una fila esté ahí, alguien tiene que entregar ese aviso. La fila no se borra al encolar: se borra cuando el correo quedó guardado. Si Redis pierde el job (un `FLUSHDB`, un Redis sin persistencia que se reinicia), el relevo lo vuelve a encolar.

`resolver()` usa el mismo patrón: el `UPDATE` a `aprobada` o `rechazada` y su `registrarAviso` van en la misma transacción.

### Qué garantiza: «al menos una vez»
El outbox garantiza que el aviso se entrega **al menos una vez** (at least once) si la transacción se confirmó. No garantiza «exactamente una vez». Hay ventanas donde el mismo aviso se procesa dos veces:

- `avisar` encola, y un segundo después el relevo ve la fila (todavía no procesada) y vuelve a encolar.
- El worker confirma su transacción y el proceso muere antes de avisarle a BullMQ que terminó. Cuando su bloqueo vence (unos 30 segundos con `lockDuration` y `stalledInterval` por defecto), BullMQ declara el job estancado (stalled) y lo vuelve a la cola una vez (`maxStalledCount: 1`).
- Un `add` que esperaba a Redis se ejecuta cuando Redis vuelve, aunque `avisar` ya se rindió y el relevo también encoló.

Por eso el consumidor tiene que ser **idempotente**: procesar el mismo aviso dos veces debe dejar el mismo resultado que procesarlo una. Es la regla general de cualquier sistema con colas.

### Cómo se evitan los duplicados: tres capas
1. **`jobId` fijo en BullMQ.** ``jobId: `${solicitudId}-${evento}` ``. Si ya existe un job con ese id en Redis, en cualquier estado, BullMQ ignora el `add` y emite el evento `duplicated`. Ojo: un job eliminado ya no cuenta como duplicado. Con `removeOnComplete: { age: 24 * 3600 }`, después de 24 horas el mismo id se podría volver a encolar. No pasa porque la fila de `avisos_pendientes` ya se borró.
2. **`referencia` única en `notificaciones`.** El `INSERT ... ON CONFLICT (referencia) DO NOTHING RETURNING id` no falla si el correo ya existe: no inserta nada y `RETURNING` no devuelve filas. Así `enviada` queda en `false` y el job termina bien.
3. **Una sola transacción en el worker.** El `INSERT` en `notificaciones` y el `DELETE FROM avisos_pendientes` se confirman juntos. No hay un estado donde el correo exista y el aviso siga pendiente para siempre, ni al revés.

El test «enviar el mismo aviso dos veces deja un solo correo» llama a `procesador.enviar` dos veces seguidas y exige una sola fila.

### `avisar()`: el tope de 2 segundos
```ts
await Promise.race([
  this.encolar(solicitudId, evento),
  new Promise((_, rechazar) =>
    setTimeout(() => rechazar(new Error(`Redis no respondió en ${ESPERA_COLA_MS} ms`)), ESPERA_COLA_MS).unref(),
  ),
]);
```
- `Promise.race` se resuelve con la primera promesa que termine. Si Redis responde en 5 ms, gana `encolar`. Si no responde, a los 2000 ms gana el rechazo.
- El `catch` solo deja un `warn` y **no relanza**. La solicitud ya está confirmada: responder 500 haría creer al cliente que no se guardó, y reintentaría.
- `.unref()` le dice a Node que ese temporizador no mantiene vivo el proceso. Sin él, un script que termina tendría que esperar hasta 2 segundos.
- El `add` perdedor no se cancela: sigue en la cola offline de ioredis y se ejecuta cuando Redis vuelve. Por eso el `jobId` es clave. Su resultado posterior lo ignora `Promise.race`, que ya lo había escuchado, así que no queda una promesa rechazada sin manejar.

La documentación de BullMQ propone otra opción: `enableOfflineQueue: false` en las conexiones de `Queue`, para que fallen al tiro sin conexión. Aquí no se usa porque `BullModule.forRootAsync` comparte una configuración entre colas y workers (y los workers sí deben esperar), y porque un timeout también cubre un Redis conectado pero lento.

### El relevo
`reencolarPendientes()` lee hasta 500 filas de `avisos_pendientes`, de la más antigua a la más nueva. Por cada una:

- `getJob(id)` devuelve `undefined` si el job no existe: lo encola.
- Si existe y `isFailed()`, gastó sus 3 intentos: `job.retry()` lo pasa de nuevo a la cola. Como `attemptsMade` no se reinicia, cada retry da **un** intento más. En la práctica, un intento por minuto hasta que funcione.
- Si está esperando, activo o con retraso, no hace nada.

`onApplicationBootstrap()` lo corre una vez al arrancar y después con `setInterval` cada 60 segundos. Tres detalles:

- **La bandera `relevando`.** Con Redis caído, `getJob` espera indefinidamente. Sin la bandera, cada minuto se apilaría otra corrida esperando.
- **`unref()`** en el intervalo, por la misma razón que en `avisar`.
- **`onModuleDestroy()` con `clearInterval`.** Al cerrar la app (`app.close()`, o `SIGTERM` con `enableShutdownHooks()`), Nest llama a este hook. Sin él, el intervalo seguiría disparando contra conexiones cerradas. En los tests, donde cada caso crea y cierra una app, aparecerían errores después de terminar.

¿Por qué un `setInterval` y no un job repetible de BullMQ? Porque el relevo existe justamente para cuando Redis falla. Si el relevo viviera en Redis, fallaría junto con lo que tiene que reparar.

Con varias instancias, todas corren el relevo. El `jobId` evita duplicados al encolar. Si dos llaman a `retry()` sobre el mismo job, la segunda falla (el job ya no está en `failed`). El `catch` de `correr` lo deja en el log y la siguiente vuelta sigue.

### El worker y sus plantillas
`@Processor(COLA_NOTIFICACIONES, { concurrency: 4 })` registra un `Worker` de BullMQ que procesa hasta 4 jobs a la vez en este proceso. `@nestjs/bullmq` cierra los workers en `onModuleDestroy`, para que los jobs en curso terminen antes de cerrar las colas.

Con `attempts: 3` y `backoff: { type: 'exponential', delay: 2000 }`, BullMQ espera `2000 × 2^(intento - 1)` ms entre intentos: 2 segundos antes del segundo y 4 antes del tercero.

Las plantillas no usan IA. Un aviso de estado es siempre el mismo texto con tres datos. Un modelo costaría tokens y segundos, y podría prometer algo («tu dinero llega mañana»). Lo único libre es `nota`, escrita por una persona del equipo.

### Errores típicos
- Los avisos se quedan en `avisos_pendientes` para siempre: el worker no está registrado (falta `ProcesadorNotificaciones` en `providers`) o falla en cada intento. Busca `Notificación … falló` en el log.
- Correos duplicados: alguien quitó el `ON CONFLICT` o el `UNIQUE` de `referencia`.
- El request tarda justo 2 segundos: Redis no está respondiendo. Revisa `docker compose ps`.
- Después de los tests, un error de conexión cerrada: falta `clearInterval` en `onModuleDestroy`.

### Para leer más
- https://microservices.io/patterns/data/transactional-outbox.html
- https://docs.bullmq.io/guide/jobs/job-ids
- https://docs.bullmq.io/guide/retrying-failing-jobs
- https://docs.bullmq.io/guide/going-to-production
