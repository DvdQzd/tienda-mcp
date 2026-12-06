# 6.4 Tareas largas

> Módulo 6 · Agentes en producción · 12 min · código: rama `modulo-06`

**Objetivo:** que un pedido de varios pasos responda `202` al tiro y que su progreso se pueda consultar después.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.3.
- `docker compose up -d` (Postgres y Redis).
- `.env` con un proveedor real (`AI_PROVIDER`, `AI_MODEL` y su API key). Con `mock` la tarea termina en milisegundos y en un solo paso (el mock siempre llama a `buscar_productos`), así que no se alcanza a ver el estado `active` ni los pasos avanzando.
- La demo se hace **sin** `x-staff-key`: con la clave, la tarea podría ajustar stock de verdad.
- Abiertos: `src/asistente/asistente.controller.ts` y `src/llm/llm.service.ts`.
- Ojo al grabar: si guardas un archivo con `start:dev` en modo watch (o haces Ctrl+C) mientras corre una tarea, el reinicio espera a que la tarea termine. Es el `enableShutdownHooks()` de la 6.2. Con un modelo real puede tardar hasta 2 minutos. Si matas el proceso con `kill -9`, la tarea queda fallida como "stalled" (ver 6.5).
- Ojo al explicar `estado()`: no te detengas en el orden en que lee el job y su estado. Ahí hay una condición de carrera que se descubre y se arregla en la 8.10.

## En pantalla
1. Crear `src/asistente/instrucciones.ts` y mover ahí `INSTRUCCIONES_CHAT` e `INSTRUCCIONES_EQUIPO` desde el controlador (exportadas). El controlador las importa. El worker va a usar las mismas.
2. `llm.service.ts`, interfaz `Conversacion`: agregar `timeoutMs?` (por defecto `60_000`), `abortSignal?` y `alTerminarPaso?: (pasos) => void | Promise<void>`. En `conversar()`, el cálculo de `pasos` se mueve a `onStepEnd`: por cada `tool-result` o `tool-error` se agrega un paso, y al final de cada paso se llama `await alTerminarPaso?.([...pasos])`. Pasar `timeout: timeoutMs` y `abortSignal` a `generateText`.
3. Crear `src/tareas/tareas.service.ts`:
   - `DatosTarea { pregunta; equipo }` y, por ahora, `type ResultadoTarea = RespuestaConHerramientas`.
   - `crear(datos)`: `this.cola.add('conversar', datos, { jobId: randomUUID(), attempts: 1, removeOnComplete: { age: 24 * 3600 }, removeOnFail: { age: 24 * 3600 } })` dentro de `usarCola` (6.2), y devuelve `job.id`. El `jobId` aleatorio importa: BullMQ numera los jobs 1, 2, 3…, y con eso cualquiera podría leer las tareas de otros probando números.
   - `estado(id)`, también con `usarCola` en cada lectura: `getJob(id)` (si no existe, `NotFoundException` "o ya expiró"), `job.getState()`, los `pasos` desde `job.progress`, `resultado` si está `completed` y `error` (`failedReason`) si está `failed`.
4. Crear `src/tareas/procesador-tareas.ts`: `@Processor(COLA_TAREAS, { concurrency: 2, maxStalledCount: 0 })` (el `maxStalledCount` lo explicamos en la 6.5). `process(job)` llama a `llm.conversar()` con las instrucciones y herramientas según `job.data.equipo` (`puedeEscribir: equipo`, más `buscar_politicas`), `maxPasos: 10`, `timeoutMs: 120_000` y `alTerminarPaso: (pasos) => job.updateProgress({ pasos })`. Devuelve el resultado.
5. Crear `src/tareas/tareas.controller.ts`: `@Controller('asistente/tareas')` con `@UseFilters(LlmErrorFilter)`.
   - `@Post()` con `@HttpCode(202)`, body validado con Zod (`pregunta` de hasta 4000 caracteres) y `x-staff-key` → `{ id, estado: 'waiting' }`.
   - `@Get(':id')` con `ParseUUIDPipe({ errorHttpStatusCode: 404 })` → `tareas.estado(id)`. Un id que no es uuid responde 404 sin ir a Redis.
6. Crear `src/tareas/tareas.module.ts` (importa `ProductosModule` y `DocumentosModule`) y agregar `TareasModule` en `app.module.ts`.
7. Demo:
   ```bash
   curl -X POST localhost:3000/asistente/tareas -H 'content-type: application/json' \
     -d '{"pregunta":"Revisa el stock bajo y arma un resumen para reponer"}'
   # → { "id": "3f6c1a2e-…", "estado": "waiting" }
   curl localhost:3000/asistente/tareas/<id>   # el id que devolvió el POST; repetir: active con pasos → completed con resultado
   curl -i localhost:3000/asistente/tareas/1   # 404: los ids son uuid
   ```

## Decir sí o sí
- `202 Accepted` significa "recibido, se procesa después". El cliente no queda esperando al modelo: guarda el id y consulta.
- `concurrency: 2` es la perilla para no pasarse de los límites del proveedor ni del presupuesto. Se cuenta por proceso: con dos instancias de la app son cuatro tareas a la vez.
- La tarea tiene más margen que el chat (10 pasos y 2 minutos, contra 5 pasos y 60 segundos) porque nadie está mirando la pantalla.
- El progreso sale de `onStepEnd`: cada paso terminado se guarda con `job.updateProgress` y el `GET` lo lee del job.
- Los resultados se guardan unas 24 horas. Después el job se borra y el `GET` responde 404.
- El id de la tarea es un uuid: quien lo tiene puede ver la tarea, así que no puede ser adivinable.
- El permiso de escritura se decide en la API al encolar (`equipo` va en los datos del job), nunca en el worker: el worker no ve headers.

## Cierre
- `npm run build` compila. En la demo, el `POST` responde `202` al instante y el `GET` pasa de `waiting` o `active` a `completed`, con `pasos` y `resultado.texto`.
- "La tarea tiene `attempts: 1` y la vectorización tiene 5. En la siguiente vemos por qué."

## A fondo

### El patrón 202 más consulta
`202 Accepted` dice "recibí tu pedido, pero todavía no está hecho". El cuerpo de la respuesta lleva lo necesario para seguirlo: aquí, `{ id, estado: 'waiting' }`. El cliente consulta `GET /asistente/tareas/:id` hasta ver `completed` o `failed`. Eso se llama polling.

Alternativas reales:
- Server-Sent Events o WebSocket: el servidor avisa cuando hay avances. Menos requests, pero la conexión queda abierta y hay que manejar reconexiones.
- Webhook: el cliente deja una URL y el servidor la llama al terminar. Sirve entre sistemas, no para un navegador.
- `QueueEvents` de BullMQ: escucha el stream `bull:tareas-agente:events` y reacciona a `progress` o `completed`. Es la pieza que usarías para empujar eventos por SSE.

El polling es lo más simple de implementar y de probar. Por eso es la primera opción.

### Qué pasa en Redis durante una tarea
1. `cola.add('conversar', { pregunta, equipo }, { jobId: randomUUID(), attempts: 1, ... })` crea el hash `bull:tareas-agente:<uuid>` con `data` como JSON y lo empuja a `wait`.
2. Uno de los 2 workers del proceso lo mueve a `active`, crea el lock y llama a `process(job)`.
3. Cada vez que termina un paso del modelo, `onStepEnd` agrega los pasos nuevos y llama a `alTerminarPaso`. El worker hace `job.updateProgress({ pasos })`. El script `updateProgress-3.lua` hace un `HSET` del campo `progress` y agrega un evento `progress` al stream.
4. Al terminar, el valor que devuelve `process` se guarda como JSON en `returnvalue`, y el id pasa al sorted set `:completed`. Si `process` lanzó un error, el mensaje queda en `failedReason` y el id en `:failed`.

`estado(id)` lee ese hash con `getJob(id)`. Después pregunta el estado con `job.getState()`, que corre un script que busca el id en `:completed`, `:failed`, `:delayed`, `:prioritized`, `:active`, `:wait` y `:paused`. Los valores posibles son `completed`, `failed`, `delayed`, `prioritized`, `active`, `waiting`, `waiting-children` y `unknown`. Una cola pausada también responde `waiting`.

Si nunca se llamó `updateProgress`, `job.progress` vale `0`. Por eso el código hace `(job.progress as ...) || {}`: el `0` se convierte en un objeto vacío y `pasos` sale como `[]`.

Hay un detalle en el orden de esas dos lecturas: entre `getJob` y `getState`, el job puede terminar. La 8.10 lo descubre y lo arregla.

### Por qué el id es un uuid
Sin `jobId`, BullMQ usa el contador `bull:tareas-agente:id`, que entrega 1, 2, 3… Con eso, cualquiera podría pedir `/asistente/tareas/41` y leer la tarea de otra persona, incluidas las respuestas del modelo. Un uuid v4 tiene 122 bits aleatorios: adivinar uno no es viable.

El id funciona como una llave: quien lo tiene ve la tarea. No hay más autenticación en este módulo. El `ParseUUIDPipe({ errorHttpStatusCode: 404 })` responde 404 a `/asistente/tareas/1` antes de ir a Redis.

Otro efecto del `jobId`: BullMQ no agrega un job si ya existe otro con el mismo id en la cola. Con un uuid nuevo cada vez, eso no pasa. Pero la misma propiedad sirve para evitar duplicados a propósito (lo verás en la 6.5).

### Tiempos: el timeout, el lock y la concurrencia
- `timeoutMs: 120_000` se pasa a `generateText` como `timeout`. Es el tiempo total de la conversación, todos los pasos juntos. Si se cumple, el AI SDK aborta y la tarea queda `failed` con el motivo.
- El lock dura 30 s y el worker lo renueva cada 15 s. Una tarea de 2 minutos no tiene problema mientras el proceso esté vivo y el event loop no se bloquee. Las llamadas al modelo son I/O, así que no lo bloquean.
- `concurrency: 2` limita cuántas tareas corre este proceso a la vez. Una tercera espera en `wait`. Con dos instancias de la app, son cuatro tareas en paralelo.

### Cuánto dura el resultado
`removeOnComplete: { age: 24 * 3600 }` no programa un borrado a las 24 horas. BullMQ limpia de forma perezosa: cada vez que otra tarea termina, revisa el sorted set `:completed` y borra las que tengan más de 24 horas. Si no termina ninguna otra tarea, la vieja sigue ahí. Por eso el guion dice "unas 24 horas".

### Por qué `equipo` va en los datos
El worker no tiene request ni headers: solo el job. El permiso se calcula en la API con `acceso.esEquipo(clave)` y viaja como un booleano. El worker confía en él. Eso es seguro mientras solo la API pueda escribir en Redis. Si Redis queda expuesto en internet, cualquiera podría encolar `equipo: true`.

### Errores típicos
- El `GET` se queda en `waiting` para siempre: no hay ningún worker para `tareas-agente`. Revisa que `ProcesadorTareas` esté en los `providers` de `TareasModule` y que `TareasModule` esté en `AppModule`.
- La tarea queda `failed` con `job stalled more than allowable limit`: el proceso murió sin cierre ordenado con la tarea a medias (un `kill -9`, o falta el `enableShutdownHooks()` de la 6.2). Es el `maxStalledCount: 0` de la 6.5.
- `failed` con un error de timeout: la conversación pasó los 2 minutos. Mira `pasos` para ver dónde se fue el tiempo.
- `404` con un id que funcionaba ayer: la tarea expiró y se limpió.
- `503` con `Redis no responde` en el `POST` o el `GET`: Redis está caído. Sin `usarCola`, el request quedaría colgado hasta que vuelva (6.2).

### Para leer más
- https://www.rfc-editor.org/rfc/rfc9110#name-202-accepted
- https://docs.bullmq.io/guide/jobs/job-ids
- https://docs.nestjs.com/techniques/queues
