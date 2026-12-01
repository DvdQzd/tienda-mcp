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
