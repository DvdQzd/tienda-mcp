# 6.3 La vectorización pasa a una cola

> Módulo 6 · Agentes en producción · 12 min · código: rama `modulo-06`

**Objetivo:** que editar un producto encole su vectorización con reintentos, sin jobs repetidos y sin guardar vectores viejos.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.2.
- `docker compose up -d` (Postgres y Redis).
- `.env`: `AI_PROVIDER=mock`, `EMBEDDINGS_PROVIDER=mock` y `STAFF_API_KEY` (16 caracteres o más) para el `PATCH` de la demo.
- Abiertos: `src/productos/productos-vectorizacion.service.ts` y `src/productos/productos.module.ts`.
- Después de grabar, devolver la descripción original de `LIN-BEI-M` (paso 7).

## En pantalla
1. `productos-vectorizacion.service.ts`: mostrar el `@OnEvent(EVENTO_TEXTO_CAMBIADO)` del 5b, que vectoriza ahí mismo y solo atrapa el error. Inyectar la cola en el constructor:
   ```ts
   @InjectQueue(COLA_VECTORIZACION) private readonly cola: Queue<{ sku: string }>,
   ```
2. Reemplazar el cuerpo de `alCambiarTexto` por un `this.cola.add('sincronizar', { sku }, { ... })` dentro de `usarCola` (6.2), en un `try/catch` que deja un warning si Redis no responde. Con estas opciones:
   - ``deduplication: { id: `producto:${sku}`, keepLastIfActive: true }``
   - `attempts: 5` y `backoff: { type: 'exponential', delay: 2_000 }` (espera 2, 4, 8 y 16 s)
   - `removeOnComplete: true` y `removeOnFail: { age: 7 * 24 * 3600 }` (los fallidos quedan una semana para revisarlos)
3. Crear `src/productos/procesador-vectorizacion.ts`: `@Processor(COLA_VECTORIZACION, { concurrency: 4 })`, `extends WorkerHost`. `process(job)` llama a `this.vectorizacion.sincronizar(job.data.sku)`. Un `@OnWorkerEvent('failed')` deja un warning con el intento (`attemptsMade/attempts`).
4. `productos.module.ts`: agregar `ProcesadorVectorizacion` a los `providers`.
5. `vectorizarYGuardar()`: cambiar `tx.update(Producto, producto.sku, ...)` por la escritura optimista. El `where` lleva el `sku` y también `nombre`, `descripcion`, `categoria` y `color` tal como se leyeron. Si alguien editó el producto mientras esperábamos al proveedor, el `UPDATE` no toca ninguna fila.
6. Demo (con la app corriendo):
   ```bash
   curl -X PATCH localhost:3000/productos/LIN-BEI-M -H 'x-staff-key: <tu STAFF_API_KEY>' \
     -H 'content-type: application/json' -d '{"descripcion":"Polera de lino, fresca para el verano."}'
   curl localhost:3000/productos/vectorizacion   # → "pendientes": 0
   ```
7. Devolver la descripción original, para que la búsqueda de las lecciones siguientes dé lo mismo que en el guion:
   ```bash
   curl -X PATCH localhost:3000/productos/LIN-BEI-M -H 'x-staff-key: <tu STAFF_API_KEY>' \
     -H 'content-type: application/json' \
     -d '{"descripcion":"Polera liviana de lino, fresca y transpirable para el calor del verano, la playa o vacaciones al norte."}'
   ```
   Este `PATCH` también cambia el texto, así que encola otra vectorización. Es lo esperado: un momento después, `pendientes` vuelve a 0.

## Decir sí o sí
- El evento ya no vectoriza: solo encola. La API responde igual de rápido y el trabajo corre en un worker que reintenta si el proveedor falla.
- El job lleva solo el SKU. El worker lee el texto actual al correr, así que no importa qué edición creó el job.
- Deduplicación: mientras el job espera en la cola, otras ediciones del mismo producto no crean jobs nuevos. Si llega una edición mientras el job corre, `keepLastIfActive` agenda uno más para cuando termine. Nunca hay más de dos: uno corriendo y uno esperando.
- Escritura optimista: si el texto cambió mientras se esperaba al proveedor, ese vector se descarta, porque describe algo que ya no existe. El job que viene después calcula el bueno.
- Si se agotan los 5 intentos, o si Redis no responde al encolar, el producto queda pendiente y el backfill del 5b lo arregla la próxima vez que corra (al arrancar con `VECTORIZAR_AL_ARRANCAR=true`, o con `npm run vectorizar`).
- Desde ahora `npm run vectorizar` también necesita Redis: levanta la app entera, y la app se conecta a la cola al arrancar. Antes de correrlo, `docker compose up -d`.

## Cierre
- `npm run build` compila. En la demo, `GET /productos/vectorizacion` muestra `pendientes: 0` un momento después del `PATCH`. La falla y el reintento se ven en el test de la 6.9.
- "Vectorizar es fácil de reintentar. Un agente que conversa con herramientas, no tanto. Vamos a las tareas largas."

## A fondo

### El ciclo de vida de un job de vectorización
Sigamos un `PATCH /productos/LIN-BEI-M` que cambia la descripción.

1. `ProductosService.actualizar()` guarda en Postgres y emite `producto.texto-cambiado` con `this.eventos.emit(...)`. No espera a los listeners: el `PATCH` responde igual de rápido.
2. `alCambiarTexto` llama a `cola.add('sincronizar', { sku: 'LIN-BEI-M' }, opciones)` a través de `usarCola`. El script Lua revisa la deduplicación: intenta `SET bull:vectorizacion:de:producto:LIN-BEI-M <id> NX`. Si la llave no existía, guarda el hash del job y empuja el id a `bull:vectorizacion:wait`.
3. Un worker libre (hay hasta 4 por proceso, por `concurrency: 4`) mueve el id de `wait` a `active` y crea el lock `bull:vectorizacion:<id>:lock` con 30 s de vida. El worker lo renueva cada 15 s mientras trabaja.
4. Se llama a `process(job)`, que hace `vectorizacion.sincronizar('LIN-BEI-M')`. Esa función lee el producto actual, solo si está pendiente, llama al proveedor y guarda.
5. Si `process` termina bien, el script `moveToFinished` borra la llave de deduplicación. Como hay `removeOnComplete: true`, borra también el hash del job. Si quedó una edición guardada para después (ver abajo), crea el job siguiente.
6. Si `process` lanza un error, BullMQ suma un intento (`atm`). Si quedan intentos, calcula el backoff y deja el job en `:delayed`. Cuando se cumple el plazo, vuelve a `wait` y se repite desde el paso 3.
7. Al quinto fallo, el job pasa a `:failed`. Con `removeOnFail: { age: 7 * 24 * 3600 }`, ahí queda una semana. La llave de deduplicación se borra, así que la próxima edición crea un job nuevo.

### El backoff exponencial, con números
La fórmula de BullMQ es `2 ^ (intentosHechos - 1) * delay`. Con `delay: 2_000`:
- Falla el intento 1: espera 2 s.
- Falla el 2: espera 4 s.
- Falla el 3: espera 8 s.
- Falla el 4: espera 16 s.
- Falla el 5: no hay más intentos.

En total son unos 30 s de espera entre intentos, más lo que tarde cada llamada. Además, `embedMany` ya reintenta 2 veces por su cuenta (`maxRetries: 2`) los errores que el AI SDK considera reintentables: 408, 409, 429 y 5xx. Un error que no sea de la API, como un `Error` cualquiera, no lo reintenta el AI SDK, pero sí BullMQ.

El backoff existe para no golpear a un proveedor que ya está con problemas. Si reintentaras de inmediato, cinco intentos se gastarían en un segundo, justo cuando el proveedor más necesita respirar.

### Deduplicación con `keepLastIfActive`, paso a paso
Tres ediciones seguidas de `LIN-BEI-M`:
- Edición 1: no hay llave `de:producto:LIN-BEI-M`. Se crea el job A y la llave apunta a A.
- Edición 2, con A todavía en `wait`: el `SET … NX` falla. A no está activo, así que la edición se descarta. No importa: cuando A corra, va a leer el texto actual.
- A pasa a `active`. Llega la edición 3: el `SET … NX` falla, pero A está activo. Con `keepLastIfActive`, BullMQ guarda los datos del job nuevo en el hash `bull:vectorizacion:dn:producto:LIN-BEI-M`. Si llegan más ediciones, ese hash se sobrescribe.
- A termina: se borra la llave `de:` y, como existe `dn:`, se crea el job B con esos datos. B lee el texto final.

El resultado es lo que dice la documentación: como máximo dos jobs por producto, uno activo y uno esperando. Si A está en `:delayed` esperando un reintento, no cuenta como activo: una edición nueva se absorbe y el reintento lee el texto actual igual.

### Por qué el job lleva solo el SKU
Si el job llevara el texto, un job viejo podría guardar un vector de un texto que ya no existe. Con solo el SKU, el worker siempre lee el estado actual de la fila. Además, el hash del job en Redis queda chico.

### La escritura optimista en SQL
El `tx.update(Producto, { sku, nombre, descripcion, categoria, color }, { ... })` genera algo así:

```sql
UPDATE productos
SET embedding = $1, embedding_hash = $2, embedding_modelo = $3
WHERE sku = $4 AND nombre = $5 AND descripcion = $6 AND categoria = $7 AND color = $8
```

Si alguien cambió la descripción mientras el proveedor calculaba, la condición no calza, el `UPDATE` afecta 0 filas y el vector se descarta en silencio. El producto sigue pendiente y el job siguiente lo arregla.

Alternativas:
- `SELECT … FOR UPDATE` antes de llamar al proveedor: bloquea la fila durante segundos, con una transacción abierta esperando una API externa. Mala idea.
- Una columna `version` que suba en cada edición: funciona igual de bien, pero agrega una columna y obliga a mantenerla. Comparar los textos aprovecha que justo esos campos son los que se vectorizan.

### El hueco entre Postgres y Redis
Guardar el producto y encolar el job son dos escrituras en dos sistemas distintos. Si el proceso muere después del `save` y antes de que el `add` llegue a Redis, el job se pierde. Lo mismo si Redis está caído: a los 2 s, `usarCola` se rinde y el log muestra `No se pudo encolar la vectorización de LIN-BEI-M: Las colas no están disponibles…`. El `PATCH` ya había respondido, porque el evento no se espera.

La red de seguridad es el backfill del 5b: toma todo lo que esté pendiente. La solución formal se llama "outbox": guardar el pedido en una tabla de Postgres dentro de la misma transacción y que otro proceso lo pase a la cola. Para vectorizar no vale la pena, porque el backfill ya cubre el caso.

### Errores típicos
- En el log, `Vectorizar LIN-BEI-M falló (intento 1/5): …`. El evento `failed` del worker se emite en cada intento fallido, no solo en el último. Si ves `5/5`, el job quedó en `:failed`.
- Para ver los fallidos: `docker compose exec redis redis-cli ZRANGE bull:vectorizacion:failed 0 -1` y luego `HGET bull:vectorizacion:<id> failedReason`.
- `pendientes` no baja a 0 después del `PATCH`: revisa que `ProcesadorVectorizacion` esté en los `providers` de `ProductosModule`. Sin él, los jobs se acumulan en `wait` y nadie los toma.
- `npm run vectorizar` falla con `ECONNREFUSED`: levanta la app entera, y la app se conecta a Redis al arrancar.

### Para leer más
- https://docs.bullmq.io/guide/jobs/deduplication
- https://docs.bullmq.io/guide/retrying-failing-jobs
- https://docs.bullmq.io/guide/queues/auto-removal-of-jobs
