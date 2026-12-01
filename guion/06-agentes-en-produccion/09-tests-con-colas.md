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
   - Antes de levantar la app, `flushdb()` con `ioredis` sobre la db de tests.
   - El `TRUNCATE` suma `conversaciones`, `mensajes` y `uso_diario`.
3. `test/produccion.spec.ts`, con 9 tests en cuatro bloques:
   - **Memoria (2):** la segunda pregunta llega al modelo con la conversación anterior y con el resultado viejo compactado (está `omitido para ahorrar tokens` y no está `PLN-GRI-XL`). Una conversación que no existe responde 404.
   - **Control de costos (2):** cada llamada suma sus tokens (10 de entrada y 5 de salida, los del mock). Con el día gastado, el chat responde 429 sin llamar al modelo y `POST /asistente/tareas` también.
   - **Tareas (3):** el 202 y el resultado después, con `esperarTarea()` sobre `vi.waitFor` (máximo 5 s, revisando cada 50 ms). El permiso se decide al encolar: sin clave el modelo no recibe `ajustar_stock` y con clave sí. Si el modelo falla, la tarea queda `failed` con el motivo.
   - **Vectorización por cola (2):** tres ediciones seguidas terminan con el vector del último texto. Si el proveedor falla una vez, el reintento a los 2 s termina vectorizando.
4. En `asistente.spec.ts`, el test de validación suma `GET /asistente/tareas/123` → 404 (los ids son uuid).
5. Correr la suite:
   ```bash
   npm test   # → 62 tests en verde
   ```

## Decir sí o sí
- Los workers corren dentro de la app de test, igual que en desarrollo. Si en producción hace falta, se pueden mover a otro proceso que levante solo los workers.
- `vi.waitFor` en vez de un `sleep` fijo: el test espera solo lo necesario y falla con un tiempo acotado.
- `flushdb()` antes de cada `crearApp()`: ningún job de un test anterior se procesa en el siguiente. Como es la db 1, no toca las colas de desarrollo.
- El test del reintento es el único lento, porque espera el backoff de 2 s. Por eso tiene su propio timeout de 15 s.
- El modelo de los tests es un `MockLanguageModelV4` con respuestas en orden (`llamar(...)` y después `texto(...)`): el test decide qué "responde" el modelo.

## Cierre
- `npm test` muestra 62 tests pasando, los 53 del 5b más los 9 nuevos. Es el estado de la rama `modulo-06`.
- "El asistente ya está listo para producción. En el módulo 7 le toca al servidor MCP: login con GitHub, roles y deploy."
