# 6.9 Tests con colas

> Módulo 6 · Agentes en producción · 8 min · código: rama `modulo-06`

**Objetivo:** probar la memoria, el presupuesto, las tareas y los reintentos de la cola sin esperar más de la cuenta.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.8. Para comparar, la rama `modulo-06`.
- `docker compose up -d` (Postgres y Redis). Los tests usan la base `tienda_test` y la db 1 de Redis, así que la app de desarrollo puede seguir corriendo.
- Abiertos: `test/setup.ts`, `test/helpers.ts` y `test/produccion.spec.ts`.

## En pantalla
1. `test/setup.ts`: además de `REDIS_URL` (de la 6.2), `PRESUPUESTO_TOKENS_DIARIO = '1000000'`, para que el control de presupuesto también corra en los tests.
2. `test/helpers.ts`, en `crearApp()`:
   - Antes de levantar la app, `flushdb()` con `ioredis` sobre la db de tests, con `maxRetriesPerRequest: 0`. Si Redis no está, el test falla al tiro con `Redis no responde en redis://localhost:6379/1 (¿docker compose up -d?)`.
   - El `TRUNCATE` suma `conversaciones`, `mensajes` y `uso_diario`.
3. `test/produccion.spec.ts`, con 9 tests en cuatro bloques:
   - **Memoria (2):** la segunda pregunta llega al modelo con la conversación anterior y con el resultado viejo compactado (está `omitido para ahorrar tokens` y no está `PLN-GRI-XL`). Una conversación que no existe responde 404.
   - **Control de costos (2):** cada llamada suma sus tokens (10 de entrada y 5 de salida, los del mock). Con el día gastado, el chat responde 429 sin llamar al modelo y `POST /asistente/tareas` también.
   - **Tareas (3):** el 202 y el resultado después, con `esperarTarea()` sobre `vi.waitFor` (máximo 5 s, revisando cada 50 ms). El permiso se decide al encolar: sin clave el modelo no recibe `ajustar_stock` y con clave sí. Si el modelo falla, la tarea queda `failed` con el motivo.
   - **Vectorización por cola (2):** tres ediciones seguidas terminan con el vector del último texto. Si el proveedor falla una vez, el reintento a los 2 s termina vectorizando.
4. En `asistente.spec.ts`, el test de validación suma `GET /asistente/tareas/123` → 404 (los ids son uuid).
5. Crear `test/redis-caido.spec.ts`, con la app apuntando a `redis://localhost:6399`, donde no hay Redis. Dos tests: `POST /asistente/tareas` responde 503 en menos de 4 s, y un `PATCH` de producto responde 200 y el listener deja su warning en vez de quedar esperando.
6. Crear `test/conexion-redis.spec.ts`, dos tests de `conexionRedis` sin levantar la app: una clave con `%40` y `%25` llega decodificada (`p@ss%word`), y `rediss://.../4` activa TLS y lee la db 4, mientras `redis://localhost:6379` queda en la db 0, sin TLS ni credenciales.
7. Correr la suite:
   ```bash
   npm test   # → 74 tests en verde
   ```

## Decir sí o sí
- Los workers corren dentro de la app de test, igual que en desarrollo. Si en producción hace falta, se pueden mover a otro proceso que levante solo los workers.
- `vi.waitFor` en vez de un `sleep` fijo: el test espera solo lo necesario y falla con un tiempo acotado.
- `flushdb()` antes de cada `crearApp()`: ningún job de un test anterior se procesa en el siguiente. Como es la db 1, no toca las colas de desarrollo.
- El test del reintento es el único lento, porque espera el backoff de 2 s. Por eso tiene su propio timeout de 15 s.
- El modelo de los tests es un `MockLanguageModelV4` con respuestas en orden (`llamar(...)` y después `texto(...)`): el test decide qué "responde" el modelo.

## Cierre
- `npm test` muestra 74 tests pasando: los 61 del 5b más 13 nuevos (9 de `produccion.spec.ts`, 2 de `redis-caido.spec.ts` y 2 de `conexion-redis.spec.ts`). Es el estado de la rama `modulo-06`.
- "El asistente ya está listo para producción. En el módulo 7 le toca al servidor MCP: login con GitHub, roles y deploy."

## A fondo

### Qué es real y qué es simulado
Los tests de `produccion.spec.ts` son de integración:
- Real: Postgres (`tienda_test`), Redis (db 1), BullMQ, los workers y todo Nest. `crearApp()` levanta el `AppModule` completo.
- Simulado: el modelo de lenguaje (`MockLanguageModelV4`) y, en un test, el de embeddings (`MockEmbeddingModelV4`). Se reemplazan con `overrideProvider(LLM_MODEL)` y `overrideProvider(EMBEDDING_MODEL)`.

La alternativa sería simular BullMQ: reemplazar el `Queue` por un objeto que llame al procesador directo. Los tests serían más rápidos y no necesitarían Redis, pero no probarían lo importante: la deduplicación, el backoff, el `jobId` y el paso de datos por JSON. Esos comportamientos viven en los scripts Lua de BullMQ, no en tu código.

### `flushdb()` y la db 1
`crearApp()` abre una conexión con ioredis a `REDIS_URL`, que en los tests es `redis://localhost:6379/1`, y llama a `flushdb()`. Eso borra todas las llaves de la db 1 y no toca la db 0 de desarrollo. Así, ningún job de un test anterior (por ejemplo, un reintento en `:delayed`) aparece en el siguiente.

`flushdb` borra la db entera, no solo las llaves de BullMQ. Por eso es importante que los tests usen una db propia. Si alguien pone `REDIS_URL_TEST` apuntando a la db 0, los tests vacían las colas de desarrollo.

### Cómo se cierra cada app
`afterEach(() => app?.close())`. `app.close()` corre los hooks de cierre de Nest aunque no se haya llamado `enableShutdownHooks()`. Ahí `BullExplorer.onModuleDestroy` llama a `worker.close()`, que espera los jobs en curso antes de cerrar las conexiones. Después se cierran las colas.

Por eso un test no deja jobs a medias: si un worker estaba procesando, el cierre espera a que termine. Sin eso, el siguiente test vería locks huérfanos.

### `vi.waitFor` en vez de `sleep`
`vi.waitFor(callback, { timeout, interval })` llama al callback cada `interval` ms hasta que no lance un error, o hasta que se cumpla `timeout`. Los valores por defecto son 1000 ms y 50 ms. En `esperarTarea` se usan 5000 y 50.

Con un `sleep(3000)` fijo, el test siempre espera 3 s, aunque la tarea termine en 30 ms. Y si un día la máquina va lenta y tarda 3,1 s, falla sin razón. `waitFor` espera lo justo y falla con un tiempo acotado y un mensaje claro: el último error del callback.

### El test del reintento, paso a paso
1. `crearApp({ embeddings, vectorizarProductos: true })` corre el backfill con `fallasPendientes = 0`: todo se vectoriza bien.
2. `fallasPendientes = 1` y se edita `ZIP-GRI-M`. El evento encola el job.
3. El worker llama a `embedMany`, que llama a `doEmbed` y recibe `Error('timeout del proveedor')`. Es un `Error` común, no un `APICallError`: el AI SDK no lo reintenta y lo lanza de inmediato.
4. `process` falla. BullMQ registra el intento 1 de 5 y deja el job en `:delayed` por 2 s (`2 ^ 0 * 2000`).
5. Pasados los 2 s, el job vuelve a `wait`, el worker lo toma, `doEmbed` funciona y se guarda el vector.
6. `vi.waitFor` (8 s, revisando cada 100 ms) ve `tiene: true`. Al final se verifica que la falla sí ocurrió: `fallasPendientes` es 0.

El timeout del test es 15 s porque solo el backoff ya toma 2 s, y hay que sumar el arranque de la app y el backfill.

### El test con Redis caído
`redis-caido.spec.ts` cambia `REDIS_URL` dentro de `vi.hoisted`, que corre antes de los `import`. Hace falta porque `ConfigModule` lee el entorno al importar `AppModule`. Por eso es un archivo aparte: Vitest aísla cada archivo y los demás siguen con la db 1.

No usa `crearApp()`, porque su `flushdb()` fallaría. La app arranca igual sin Redis: Nest no espera la conexión de las colas. Lo que prueba es `usarCola` de la 6.2: el `POST` tarda los 2 s del tope y responde 503.

Dos detalles del `afterAll`:
- Sin conexión, `worker.close()` espera a que Redis aparezca. Por eso los workers se cierran con `close(true)`, que no espera, antes de `app.close()`.
- BullMQ imprime cada `ECONNREFUSED` con `console.error`. El test lo silencia con `vi.spyOn(console, 'error')` para no llenar la salida.

### El test de las tres ediciones
Las tres llamadas a `actualizar()` emiten tres eventos casi juntos. Según el momento en que el worker tome el primer job, la segunda y la tercera edición se absorben o quedan guardadas en `dn:` para después. El test no depende de cuál de esos caminos ocurra. Solo exige el resultado final: el `embedding_hash` de la fila es el hash del texto final. Eso se cumple siempre, porque el último job en correr lee el texto final, y la escritura optimista descarta cualquier vector de un texto viejo.

### El test del permiso
`MockLanguageModelV4` guarda cada llamada en `doGenerateCalls`. Cada entrada trae las `tools` que recibió el modelo. `nombresDeTools(modelo, 0)` lista las de la primera tarea, creada sin clave: no está `ajustar_stock`. La segunda, con `x-staff-key`, sí lo tiene. Así se prueba que `equipo` viajó bien por Redis hasta el worker, sin mirar la implementación.

### Errores típicos
- Casi todos los tests fallan con `Redis no responde en redis://localhost:6379/1`: Redis no está arriba. `docker compose up -d` y vuelve a correr. Con `maxRetriesPerRequest: null` en esa conexión, el `flushdb()` esperaría para siempre y los tests se colgarían hasta el timeout del hook.
- `relation "conversaciones" does not exist`: la base `tienda_test` no tiene la migración nueva. La app la aplica al arrancar (`migrationsRun: true`); revisa que esté registrada en `opciones.ts`.
- El test del reintento pasa a veces y a veces no: revisa que nada más esté consumiendo la db 1, por ejemplo otra corrida de tests en paralelo. Comparten las colas.
- `esperarTarea` falla por timeout y el último error muestra la tarea en `waiting`: el worker de tareas no está registrado o la app de test no lo levantó.

### Para leer más
- https://vitest.dev/api/vi#vi-waitfor
- https://docs.nestjs.com/fundamentals/lifecycle-events
- https://docs.bullmq.io/guide/going-to-production
