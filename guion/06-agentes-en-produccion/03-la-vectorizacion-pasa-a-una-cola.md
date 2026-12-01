# 6.3 La vectorización pasa a una cola

> Módulo 6 · Agentes en producción · 12 min · código: rama `modulo-06`

**Objetivo:** que editar un producto encole su vectorización con reintentos, sin jobs repetidos y sin guardar vectores viejos.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.2.
- `docker compose up -d` (Postgres y Redis).
- `.env`: `AI_PROVIDER=mock`, `EMBEDDINGS_PROVIDER=mock` y `STAFF_API_KEY` (16 caracteres o más) para el `PATCH` de la demo.
- Abiertos: `src/productos/productos-vectorizacion.service.ts` y `src/productos/productos.module.ts`.

## En pantalla
1. `productos-vectorizacion.service.ts`: mostrar el `@OnEvent(EVENTO_TEXTO_CAMBIADO)` del 5b, que vectoriza ahí mismo y solo atrapa el error. Inyectar la cola en el constructor:
   ```ts
   @InjectQueue(COLA_VECTORIZACION) private readonly cola: Queue<{ sku: string }>,
   ```
2. Reemplazar el cuerpo de `alCambiarTexto` por un `this.cola.add('sincronizar', { sku }, { ... })` con estas opciones:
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

## Decir sí o sí
- El evento ya no vectoriza: solo encola. La API responde igual de rápido y el trabajo corre en un worker que reintenta si el proveedor falla.
- El job lleva solo el SKU. El worker lee el texto actual al correr, así que no importa qué edición creó el job.
- Deduplicación: mientras el job espera en la cola, otras ediciones del mismo producto no crean jobs nuevos. Si llega una edición mientras el job corre, `keepLastIfActive` agenda uno más para cuando termine. Nunca hay más de dos: uno corriendo y uno esperando.
- Escritura optimista: si el texto cambió mientras se esperaba al proveedor, ese vector se descarta, porque describe algo que ya no existe. El job que viene después calcula el bueno.
- Si se agotan los 5 intentos, el producto queda pendiente y el backfill del 5b lo arregla la próxima vez que corra (al arrancar con `VECTORIZAR_AL_ARRANCAR=true`, o con `npm run vectorizar`).
- Desde ahora `npm run vectorizar` también necesita Redis: levanta la app entera, y la app se conecta a la cola al arrancar. Antes de correrlo, `docker compose up -d`.

## Cierre
- `npm run build` compila. En la demo, `GET /productos/vectorizacion` muestra `pendientes: 0` un momento después del `PATCH`. La falla y el reintento se ven en el test de la 6.9.
- "Vectorizar es fácil de reintentar. Un agente que conversa con herramientas, no tanto. Vamos a las tareas largas."
