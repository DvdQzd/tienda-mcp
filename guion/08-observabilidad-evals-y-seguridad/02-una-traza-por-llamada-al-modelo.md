# 8.2 Una traza por llamada al modelo

> Módulo 8 · Observabilidad, evals y seguridad · 12 min · código: rama `modulo-08`

**Objetivo:** que cada llamada al modelo deje una fila en `trazas_llm`, unida a su request por un `x-request-id`.

## Antes de grabar
- Rama `modulo-07` como punto de partida; tener `modulo-08` a mano para copiar los archivos nuevos.
- `docker compose up -d`. `.env` con `AI_PROVIDER=mock` y `STAFF_API_KEY` (16 caracteres o más).
- En la terminal de `curl`: `export STAFF_API_KEY=...` con el mismo valor del `.env`.
- Archivos abiertos: `src/llm/llm.service.ts` y `src/configurar-app.ts`.

## En pantalla
1. **Migración** `src/database/migrations/1764540000004-trazas.ts`: tabla `trazas_llm` con `request_id`, `origen`, `operacion`, `modelo`, `resultado`, `error`, tokens, `costo_usd`, `duracion_ms`, `pasos`, `herramientas text[]` y `vista_previa`, más índices por `creado` y `request_id`. Registrarla en `src/database/opciones.ts`. Se aplica sola al arrancar (`migrationsRun: true`).
2. **Contexto** `src/observabilidad/contexto.ts`: un `AsyncLocalStorage<Contexto>` con `requestId` y `origen`.
   - `contexto.actual()` lo lee desde cualquier parte.
   - `contexto.ejecutar()` sirve para trabajo que no nace de un request (workers, scripts).
   - `middlewareContexto` respeta un `x-request-id` válido (`/^[\w-]{8,64}$/`) o genera un UUID, lo devuelve en la respuesta y usa el método y la ruta como origen (`` `${req.method} ${req.path}` ``, por ejemplo `"POST /asistente/chat"`).
3. `src/configurar-app.ts`: `app.use(middlewareContexto)` antes de `cookieParser()`.
4. **`TrazasService`** (`src/observabilidad/trazas.service.ts`) con `registrar()` y `recientes()`. Mostrar el `try/catch` de `registrar()`: si el insert falla, deja un `warn` en el log y sigue. Después escribe una línea de log con el request id. `ObservabilidadModule` es `@Global()`: `LlmService` lo inyecta sin importar nada. Agregarlo en `app.module.ts`.
   - Por ahora `costo_usd` se guarda vacío (`null`); el precio llega en 8.3.
5. **`src/observabilidad/redactar.ts`**, por ahora solo con `vistaPrevia()`: junta espacios y corta en 200 caracteres. Los datos personales los tapamos en 8.4.
6. **`LlmService`**: inyectar `@Optional() trazas?: TrazasService` y escribir `iniciarTraza(operacion, texto)`.
   - Toma el contexto **en el momento de la llamada**, arranca el cronómetro y devuelve `terminar()` y `fallar()`.
   - Un flag `registrada` evita guardar dos veces en streaming (`onEnd` y `onError`).
   - Usarlo en los cuatro métodos: `generar`, `transmitir` (con `onEnd`, `onError` y `onAbort`: si el cliente cierra la conexión, la traza queda como `cortada`), `conversar` (con `pasos` y `herramientas`) y `extraer` (una traza por extracción, sumando los intentos; `formato_invalido` si no se logra).
7. **Tareas**: en `src/tareas/procesador-tareas.ts`, `process()` envuelve el trabajo en ``contexto.ejecutar({ requestId: `tarea:${job.id}`, origen: 'tarea' }, ...)``.
8. **`ObservabilidadController`**, solo `GET /observabilidad/llamadas` (filtros `limite`, `resultado`, `requestId`), con `x-staff-key`: las trazas muestran texto de los clientes.
9. Demo:
   ```bash
   curl -i -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Tienen polerones grises?"}'
   ```
   Esperado: el header `x-request-id` en la respuesta y, en el log del servidor, una línea con el formato `[<id>] conversar ok <ms>ms <entrada>+<salida> tokens`.
   ```bash
   curl -s "localhost:3000/observabilidad/llamadas?requestId=<id>" -H "x-staff-key: $STAFF_API_KEY"
   ```
   Esperado: una fila con `operacion: "conversar"`, `origen: "POST /asistente/chat"`, `herramientas: ["buscar_productos"]`, `pasos: 2`, tokens y `duracion_ms`. `costo_usd` en `null`.

## Decir sí o sí
- Como todo pasa por `LlmService` (módulo 2), basta con instrumentar un solo lugar: controladores, tareas y evals quedan cubiertos sin tocarlos.
- Guardar la traza nunca debe romper la respuesta: si el insert falla, se registra en el log y el cliente igual recibe lo suyo.
- `AsyncLocalStorage` hace que el request id viaje con el request sin pasarlo de función en función. Si el proxy ya manda un `x-request-id`, se respeta: un mismo id une los logs del proxy, de la app y las trazas.
- Las tareas usan `tarea:<id>` como request id porque no nacen de un request HTTP.
- Las trazas son una tabla en Postgres a propósito: se entiende en un video y no pide otro servicio. Cuando el volumen lo justifique, el AI SDK tiene opciones de telemetría para mandar esto a una herramienta externa.

## Cierre
- `npx tsc --noEmit` sin errores y la fila visible en `/observabilidad/llamadas`.
- Ya sabemos qué hizo cada llamada. En la siguiente, cuánto costó y cuánto tardó.

## A fondo

### Qué guarda una fila de `trazas_llm`
Una fila es una llamada a un método de `LlmService`, no un request HTTP. Un `POST /asistente/chat` deja una fila de `conversar`; un `POST /asistente/buscar` deja una de `extraer`. Si un mismo request llamara al modelo dos veces, habría dos filas con el mismo `request_id`.

Las columnas, en orden de importancia:
- `request_id` y `origen`: a qué request (o tarea, o corrida de evals) pertenece.
- `operacion`: `generar`, `transmitir`, `conversar` o `extraer`.
- `resultado`: `ok`, `error`, `cortada`, `esperando_aprobacion` (desde 8.8) o `formato_invalido` (solo `extraer`).
- `tokens_entrada`, `tokens_salida`, `duracion_ms` y, desde 8.3, `costo_usd`.
- `pasos` y `herramientas`: en `conversar`, cuántos pasos hizo el loop y qué herramientas se ejecutaron. En `extraer`, `pasos` es el número de intentos.
- `vista_previa`: los primeros 200 caracteres de lo último que escribió la persona.

Los dos índices responden a las dos consultas típicas: `creado DESC` para "lo último" y para el `WHERE creado > ...` del resumen, y `request_id` para "¿qué pasó con este request?".

### `AsyncLocalStorage` por dentro
`AsyncLocalStorage` (del módulo `node:async_hooks`) guarda un valor asociado a una cadena de trabajo asíncrono. Tiene dos operaciones que usa el proyecto:
- `almacen.run(datos, fn)`: ejecuta `fn` con `datos` como "store" activo.
- `almacen.getStore()`: devuelve el store activo, o `undefined` si no hay ninguno.

Lo importante es que Node propaga el store a todo lo que `fn` agenda: promesas, `await`, timers, callbacks. Por eso no hace falta pasar el request id de función en función.

```ts
almacen.run({ requestId, origen: `${req.method} ${req.path}` }, next);
```

El middleware llama a `next()` dentro de `run()`. Todo lo que Express y Nest hacen después (guards, pipes, controlador, `AsistenteService`, `LlmService`) corre dentro de ese contexto. Cuando `iniciarTraza` llama a `contexto.actual()`, recibe `{ requestId, origen }` del request que la originó, aunque haya diez requests en paralelo.

El contexto se lee **en el momento de la llamada** y se guarda en la variable `ctx`. Así, aunque `terminar()` corra después desde un callback de streaming (`onEnd`, `onAbort`), la traza ya sabe a qué request pertenece y no depende de que la librería conserve el contexto en sus callbacks.

Fuera de un request no hay store. Un worker de BullMQ recibe jobs desde Redis, no desde Express. Por eso `ProcesadorTareas.process()` abre su propio contexto con ``contexto.ejecutar({ requestId: `tarea:${job.id}`, origen: 'tarea' }, ...)``, y el script de evals hace lo mismo con origen `evals`.

### El middleware y el header `x-request-id`
- Si llega un `x-request-id` que cumple `/^[\w-]{8,64}$/` (letras, dígitos, `_` y `-`, de 8 a 64 caracteres), se respeta. Si no, se genera uno con `randomUUID()`.
- La validación evita que un cliente meta saltos de línea en tus logs (log injection) o un header de varios kilobytes en cada fila.
- `res.setHeader('x-request-id', ...)` lo devuelve siempre, así el cliente o soporte puede citarlo en un reclamo.

`req.path` no incluye la query string, así que `origen` no se llena de variantes por `?dias=7`. Ojo con rutas con parámetros: `GET /asistente/tareas/<uuid>` daría un origen distinto por cada id. Hoy no importa porque esa ruta no llama al modelo, pero si alguna vez lo hiciera, convendría usar la ruta "plantilla" para que el `GROUP BY origen` de 8.3 no se fragmente.

Se registra con `app.use()` en `configurarApp` y antes de `cookieParser()` porque tiene que ser lo primero: cualquier cosa que corra antes quedaría sin contexto.

### `iniciarTraza`: cronómetro y registro único
- `performance.now()` es un reloj monotónico: no salta si el sistema ajusta la hora, a diferencia de `Date.now()`.
- `terminar()` y `fallar()` llaman a `guardar()`, que tiene un flag `registrada`. En `streamText` se registran tres callbacks (`onEnd`, `onError` y `onAbort`) y el código no supone que llegue uno solo; el flag deja solo el primero que llegue (el comentario del código lo dice para `onEnd` y `onError`).
- Si `LlmService` se crea sin `TrazasService` (por eso `@Optional()`), `guardar()` no hace nada. Así se puede probar `LlmService` sin base de datos.

Dos detalles que conviene saber:
- `await this.uso?.verificar()` va **antes** de `iniciarTraza`. Si el presupuesto diario se agotó, la llamada se rechaza y no deja traza.
- Cuando el stream se corta (`onAbort`), la traza queda `cortada` con 0 tokens: el SDK no entrega el uso de un stream abortado a ese callback. El proveedor igual pudo cobrar lo que alcanzó a generar.

`registrar()` se espera con `await` dentro del request. Eso suma el tiempo de un `INSERT` a cada respuesta, a cambio de no perder trazas si el proceso muere justo después. La alternativa es no esperar la promesa (fire and forget) o encolar las trazas; no se hizo para mantener el flujo simple.

### Por qué una tabla y no una herramienta externa
El AI SDK tiene la opción `telemetry` (y `experimental_telemetry`) en `generateText` y `streamText`, que emite spans de OpenTelemetry. Con eso puedes mandar todo a Langfuse, Datadog o similar. Es lo que harías con mucho volumen. Aquí se eligió una tabla porque se consulta con SQL, se entiende en un video y no agrega servicios ni cuentas.

### Errores típicos
- **`relation "trazas_llm" does not exist`** en el log: la migración no está en la lista de `src/database/opciones.ts`, así que `migrationsRun` no la aplica.
- **`No se pudo guardar la traza: ...`** como `warn`: el insert falló (base caída, columna mal escrita). La respuesta al cliente sale igual; revisa el mensaje.
- **`request_id` en `null`**: la llamada al modelo ocurrió fuera de un contexto, por ejemplo en un script nuevo que no usa `contexto.ejecutar()`.
- **No ves el header en la respuesta**: el middleware no está registrado, o lo registraste después de algo que ya respondió.

### Para leer más
- https://nodejs.org/api/async_context.html
- https://ai-sdk.dev/docs/ai-sdk-core/telemetry
