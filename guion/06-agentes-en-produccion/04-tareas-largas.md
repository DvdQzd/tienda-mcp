# 6.4 Tareas largas

> Módulo 6 · Agentes en producción · 12 min · código: rama `modulo-06`

**Objetivo:** que un pedido de varios pasos responda `202` al tiro y que su progreso se pueda consultar después.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.3.
- `docker compose up -d` (Postgres y Redis).
- `.env` con un proveedor real (`AI_PROVIDER`, `AI_MODEL` y su API key). Con `mock` la tarea termina en milisegundos y en un solo paso (el mock siempre llama a `buscar_productos`), así que no se alcanza a ver el estado `active` ni los pasos avanzando.
- La demo se hace **sin** `x-staff-key`: con la clave, la tarea podría ajustar stock de verdad.
- Abiertos: `src/asistente/asistente.controller.ts` y `src/llm/llm.service.ts`.
- Ojo al grabar: no reinicies la app (ni guardes archivos con `start:dev` en modo watch) mientras corre una tarea. Esa tarea queda fallida como "stalled" (ver 6.5).
- Ojo al explicar `estado()`: no te detengas en el orden en que lee el job y su estado. Ahí hay una condición de carrera que se descubre y se arregla en la 8.10.

## En pantalla
1. Crear `src/asistente/instrucciones.ts` y mover ahí `INSTRUCCIONES_CHAT` e `INSTRUCCIONES_EQUIPO` desde el controlador (exportadas). El controlador las importa. El worker va a usar las mismas.
2. `llm.service.ts`, interfaz `Conversacion`: agregar `timeoutMs?` (por defecto `60_000`), `abortSignal?` y `alTerminarPaso?: (pasos) => void | Promise<void>`. En `conversar()`, el cálculo de `pasos` se mueve a `onStepEnd`: por cada `tool-result` o `tool-error` se agrega un paso, y al final de cada paso se llama `await alTerminarPaso?.([...pasos])`. Pasar `timeout: timeoutMs` y `abortSignal` a `generateText`.
3. Crear `src/tareas/tareas.service.ts`:
   - `DatosTarea { pregunta; equipo }` y, por ahora, `type ResultadoTarea = RespuestaConHerramientas`.
   - `crear(datos)`: `this.cola.add('conversar', datos, { jobId: randomUUID(), attempts: 1, removeOnComplete: { age: 24 * 3600 }, removeOnFail: { age: 24 * 3600 } })` y devuelve `job.id`. El `jobId` aleatorio importa: BullMQ numera los jobs 1, 2, 3…, y con eso cualquiera podría leer las tareas de otros probando números.
   - `estado(id)`: `getJob(id)` (si no existe, `NotFoundException` "o ya expiró"), `job.getState()`, los `pasos` desde `job.progress`, `resultado` si está `completed` y `error` (`failedReason`) si está `failed`.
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
