# 6.8 Presupuesto diario

> Módulo 6 · Agentes en producción · 10 min · código: rama `modulo-06`

**Objetivo:** contar los tokens del día y responder `429` sin llamar al modelo cuando se llega al tope.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.7. La tabla `uso_diario` ya existe: la creó la migración de la 6.6.
- `docker compose up -d` y `npm run start:dev`.
- `.env` con `AI_PROVIDER=mock` (sirve igual: el mock informa tokens aproximados).
- Abiertos: `src/config/env.ts`, `src/llm/llm.service.ts` y `src/tareas/tareas.controller.ts`.
- Después de grabar, borrar la fila de hoy en `uso_diario` (paso 8) para que el presupuesto no siga agotado en las lecciones siguientes.

## En pantalla
1. `env.ts`: `PRESUPUESTO_TOKENS_DIARIO` como entero positivo opcional, con un `z.preprocess` que convierte `''` en `undefined`. Así, si en el `.env` queda `PRESUPUESTO_TOKENS_DIARIO=` vacío, significa "sin tope" y no falla la validación. Agregarla a `.env.example`.
2. Crear `src/llm/uso.service.ts`:
   - `PresupuestoAgotadoError extends HttpException` con status `429`.
   - `hoy()`: `SELECT ... FROM uso_diario WHERE fecha = current_date`.
   - `verificar()`: sin presupuesto configurado no hace nada. Si el total del día llega al tope, lanza el error.
   - `registrar(uso)`: un solo UPSERT, `INSERT ... ON CONFLICT (fecha) DO UPDATE SET tokens_entrada = uso_diario.tokens_entrada + EXCLUDED.tokens_entrada, ...`. Si el uso viene en cero, no escribe.
3. `llm.module.ts`: agregar `UsoService` a `providers` y `exports`.
4. `llm.service.ts`: inyectar `@Optional() private readonly uso?: UsoService`. En `generar`, `transmitir`, `conversar` y en cada intento de `extraer` va `await this.uso?.verificar()` antes de llamar al modelo y `await this.uso?.registrar(...)` después (en `transmitir`, dentro de `onEnd`).
5. `transmitir` ahora es `async`. En `asistente.controller.ts` (`/stream`) va `const resultado = await this.llm.transmitir(...)`. Sin ese `await`, no compila.
6. `tareas.controller.ts`: inyectar `UsoService` y llamar `await this.uso.verificar()` antes de encolar.
7. Zona horaria de Postgres (el contenedor viene en UTC):
   ```bash
   docker compose exec db psql -U postgres -c "ALTER DATABASE tienda SET timezone TO 'America/Santiago'"
   ```
   Reiniciar la app para que las conexiones nuevas tomen la zona.
8. Demo: poner `PRESUPUESTO_TOKENS_DIARIO=100000` en el `.env`, reiniciar y simular un día gastado:
   ```bash
   docker compose exec db psql -U postgres tienda -c \
     "INSERT INTO uso_diario VALUES (current_date, 100000, 0) ON CONFLICT (fecha) DO UPDATE SET tokens_entrada = 100000"
   curl -i -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -d '{"pregunta":"hola"}'
   # → 429 "Se agotó el presupuesto diario del asistente (100000 tokens). Vuelve mañana."
   curl -i -X POST localhost:3000/asistente/tareas -H 'content-type: application/json' -d '{"pregunta":"hola"}'
   # → 429 también
   ```
   Al terminar, borrar la fila (`DELETE FROM uso_diario WHERE fecha = current_date`) o dejar la variable vacía.

## Decir sí o sí
- Se verifica antes y se registra después, con los tokens que reporta el proveedor.
- El UPSERT es atómico: dos requests al mismo tiempo no se pisan el contador.
- Es un tope blando. Se revisa una vez antes de cada llamada (una tarea de 10 pasos se revisa solo al principio), y varias requests simultáneas pueden pasar el control juntas. Se puede pasar un poco del tope, pero sirve para cuidar la billetera.
- Solo cuenta el modelo de lenguaje: los embeddings no pasan por `UsoService`.
- `UsoService` es `@Optional()` en `LlmService` para seguir probándolo sin base de datos: los tests de `llm.service.spec.ts` lo crean con `new LlmService(modelo)`.
- Las tareas se verifican al encolar, para no encolar trabajo que igual se va a rechazar. El worker vuelve a verificar al llamar al modelo.
- La fecha es la del servidor de Postgres (`current_date`). Sin configurar la zona horaria, el día cambiaría a las 20:00 o 21:00 de Chile.

## Cierre
- `npm run build` compila. Con el día gastado, el chat y las tareas responden `429`. Sin tope, `SELECT * FROM uso_diario` muestra cómo suben los tokens con cada pregunta.
- "Falta probar todo esto sin depender de la suerte con los tiempos de las colas. Eso viene en la última lección."

## A fondo

### De dónde salen los números
Cada respuesta del proveedor trae cuántos tokens consumió. El AI SDK los normaliza en un `LanguageModelUsage`:
- `inputTokens`: tokens de entrada, todos, incluidos los que vinieron del cache del proveedor.
- `inputTokenDetails`: el desglose en `noCacheTokens`, `cacheReadTokens` y `cacheWriteTokens`.
- `outputTokens`: tokens de salida, incluidos los de razonamiento si el modelo razona.
- `outputTokenDetails`: `textTokens` y `reasoningTokens`.
- `totalTokens` y `raw`, con la forma original del proveedor.

Todos pueden venir `undefined` si el proveedor no informa. Por eso `registrar()` hace `uso.inputTokens ?? 0`.

En `conversar()` se registra `resultado.usage`, la suma de todos los pasos. En AI SDK 6 esa suma se llamaba `totalUsage` y `usage` era solo el último paso. En la versión instalada (`ai` 7.0.186), `totalUsage` todavía existe, pero está deprecado. En `transmitir()`, `onEnd` recibe el mismo `usage` total.

### El flujo: verificar, llamar, registrar
1. `verificar()` lee el tope de `PRESUPUESTO_TOKENS_DIARIO`. Si no hay tope, no hace nada.
2. Si hay tope, corre `SELECT tokens_entrada, tokens_salida FROM uso_diario WHERE fecha = current_date`. Sin fila, el día va en cero.
3. Si `entrada + salida >= tope`, lanza `PresupuestoAgotadoError`. El modelo no se llama.
4. Después de la llamada, `registrar()` suma lo que informó el proveedor con un UPSERT.

`node-postgres` devuelve las columnas `bigint` como string, porque un `bigint` puede no caber en un `number` de JavaScript. Por eso `hoy()` hace `Number(fila?.tokens_entrada ?? 0)`. Para contar tokens de un día, un `number` alcanza de sobra.

### El UPSERT, línea por línea
```sql
INSERT INTO uso_diario (fecha, tokens_entrada, tokens_salida)
VALUES (current_date, $1, $2)
ON CONFLICT (fecha) DO UPDATE SET
  tokens_entrada = uso_diario.tokens_entrada + EXCLUDED.tokens_entrada,
  tokens_salida  = uso_diario.tokens_salida  + EXCLUDED.tokens_salida
```

- Si no existe la fila de hoy, la inserta.
- Si existe, `ON CONFLICT (fecha)` usa la llave primaria como árbitro y hace el `UPDATE`.
- `EXCLUDED` es la fila que se intentó insertar: `EXCLUDED.tokens_entrada` es el `$1`.
- `uso_diario.tokens_entrada` es el valor que ya estaba.

La documentación de Postgres garantiza que, sin otros errores, cada fila termina insertada o actualizada, incluso con mucha concurrencia. Si dos requests registran al mismo tiempo, la segunda espera el lock de la fila y suma sobre el valor nuevo. La versión ingenua, leer el total, sumar en JavaScript y escribir, perdería una de las dos sumas.

### Por qué es un tope blando
Entre `verificar()` y `registrar()` hay una llamada al modelo de varios segundos. En ese intervalo pueden pasar varias cosas:
- Diez requests simultáneas leen el mismo total, todas ven que queda espacio y todas llaman al modelo.
- Una tarea de 10 pasos se verifica una sola vez, al principio de `conversar()`.
- `registrar()` suma después: el control solo frena la llamada siguiente.

El exceso máximo es, más o menos, cuántas llamadas pueden estar en curso a la vez por lo que gasta cada una. Para un tope duro hay que reservar antes: descontar una estimación al empezar y ajustar al terminar. También ayuda `maxOutputTokens` por llamada y el límite de gasto que ofrecen los paneles de los proveedores. Esa es la defensa final, porque no depende de tu código.

### Lo que no se cuenta
Vale la pena saberlo, porque es gasto real que no aparece en `uso_diario`:
- Una llamada que falla después de consumir tokens. Si `conversar()` hace 3 pasos y el cuarto lanza un timeout, `registrar()` nunca corre y esos 3 pasos se pierden del conteo. Una alternativa es registrar en `onStepEnd`, que recibe el `usage` de cada paso.
- Un stream que el cliente corta. En `transmitir()`, `onEnd` no se llama si el `abortSignal` corta la generación. En ese caso el AI SDK llama a `onAbort`, que recibe los `steps` terminados. No se usa en el curso.
- Los embeddings. `EmbeddingsService` no pasa por `UsoService`.
- Los tokens de entrada no cuestan lo mismo que los de salida, y los del cache suelen costar menos. El tope cuenta tokens, no pesos. Si quieres un tope en plata, pondera cada columna por el precio de tu modelo.

### La fecha y la zona horaria
`current_date` usa la zona horaria de la sesión (`TimeZone`). El contenedor de Postgres viene en UTC. Chile continental está en UTC-4 en invierno y UTC-3 en verano, así que la medianoche UTC son las 20:00 o las 21:00 en Chile.

`ALTER DATABASE tienda SET timezone TO 'America/Santiago'` cambia el valor por defecto para las sesiones nuevas de esa base. Las conexiones que ya están abiertas en el pool de TypeORM conservan la zona anterior: por eso hay que reiniciar la app. Con `America/Santiago`, Postgres maneja solo el cambio de horario.

### El 429 propio y el 429 del proveedor
`PresupuestoAgotadoError` extiende `HttpException` con `HttpStatus.TOO_MANY_REQUESTS`. `LlmErrorFilter` solo atrapa `AISDKError` y `DOMException`, así que este error lo maneja el filtro por defecto de Nest, que responde `{ "statusCode": 429, "message": "Se agotó el presupuesto diario…" }`.

El otro 429 es el del proveedor, cuando te limita por velocidad. Ese sí pasa por `LlmErrorFilter` (después de los reintentos del AI SDK) y responde "El proveedor de IA está limitando las solicitudes". Mismo código, causas distintas: uno se arregla mañana, el otro en segundos.

En las tareas, el error del presupuesto puede pasar en dos lugares. Al encolar, el controlador responde 429. Si el día se agota mientras la tarea espera en la cola, el worker llama a `conversar()`, que lanza el error, y la tarea queda `failed` con ese mensaje.

### Errores típicos
- La app no arranca y la validación del `.env` reclama por `PRESUPUESTO_TOKENS_DIARIO`: pusiste algo que no es un entero positivo, como `100k` o `0`. Vacío significa "sin tope".
- TypeScript reclama en `/stream` porque `transmitir` ahora devuelve una promesa: falta el `await`.
- El tope se "resetea" a las 21:00: falta configurar la zona horaria de la base, o la app no se reinició después.
- `uso_diario` no sube con el chat: revisa que `UsoService` esté en `providers` y `exports` de `LlmModule`. Como es `@Optional()`, si Nest no lo encuentra inyecta `undefined` y no avisa.

### Para leer más
- https://www.postgresql.org/docs/current/sql-insert.html
- https://www.postgresql.org/docs/current/runtime-config-client.html
- https://ai-sdk.dev/docs/reference/ai-sdk-core/generate-text
