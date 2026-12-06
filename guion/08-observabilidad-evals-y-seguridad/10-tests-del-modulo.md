# 8.10 Tests del módulo

> Módulo 8 · Observabilidad, evals y seguridad · 8 min · código: rama `modulo-08`

**Objetivo:** cerrar el módulo con los tests del mecanismo en verde y entender la diferencia entre tests y evals.

## Antes de grabar
- Código como quedó en 8.9, o directamente la rama `modulo-08`. Si vienes tipeando, copia de `modulo-08` los specs que se explican y no se tipean: `test/observabilidad.spec.ts`, `test/evals.spec.ts` y `test/seguridad.spec.ts` completo (hasta aquí solo tenía el bloque de inyección).
- `docker compose up -d`: los tests usan la base `tienda_test` y Redis. `test/setup.ts` fija las variables que importan (proveedor `mock`, clave del equipo, precios y `LIMITE_ASISTENTE_POR_MINUTO=20`): el `.env` no influye.
- Archivos abiertos: `test/setup.ts`, `test/helpers.ts`, `test/observabilidad.spec.ts`, `test/seguridad.spec.ts`, `test/mcp-produccion.spec.ts`, `test/evals.spec.ts` y `src/tareas/tareas.service.ts`.

## En pantalla
1. **Ajustes a lo que ya existía**:
   - `test/setup.ts`: un precio ficticio, `PRECIO_ENTRADA_USD_MILLON=1` y `PRECIO_SALIDA_USD_MILLON=5`, para poder comprobar el costo, y `LIMITE_ASISTENTE_POR_MINUTO=20`, para que el test del límite no dependa del `.env`.
   - `test/helpers.ts`: el `TRUNCATE` agrega `trazas_llm` y `ajustes_stock`, así cada test parte sin trazas ni ajustes registrados.
   - `test/herramientas.spec.ts`: el helper `pedirYAprobar()` pide el ajuste, comprueba `esperando_aprobacion` y aprueba (con `aprobaciones: [...]`). Los dos tests de `ajustar_stock` vuelven a pasar.
   - `test/mcp-produccion.spec.ts`: un test nuevo con el cliente MCP del módulo 7. El mismo ajuste con la misma `claveIdempotencia`, dos veces, resta una sola vez. La misma clave con otra cantidad vuelve con `isError`. En `ajustes_stock` queda una fila con referencia `mcp:persona-del-equipo:venta-0001-abc`.
2. **`observabilidad.spec.ts`** (16 tests): la redacción (tapa email, RUT y tarjeta; el celular en cinco formatos con `it.each`, de `+56 9 8765 4321` a `987654321`; no toca SKUs, precios ni tallas; vista previa corta), la traza del chat con request id, herramientas, tokens y costo (`(20 × 1 + 10 × 5) / 1.000.000` = 0,00007 dólares), el id generado cuando no viene, el error del proveedor registrado, `tarea:<id>` en las tareas y `/observabilidad` (resumen, filtros y 403). Uno más revisa que `?dias=` y `?limite=` vacíos usan su valor por defecto y que un texto responde 400.
3. **`seguridad.spec.ts`** (13 tests): aprobación humana (pendiente sin cambiar el stock, rechazo con motivo, una sola vez → 409, sin clave → 403, aprobación inventada → 409, body inválido → 400), la tarea que se rechaza sola, los dos de inyección de prompts, el límite (20 en `200`, el 21 en `429` sin llamar al modelo) y tres de las reglas nuevas de 8.8:
   - con dos acciones pendientes, una pregunta nueva da 409, aprobar solo una da 409, y aprobar las dos juntas aplica los dos ajustes;
   - la misma llamada a `ajustar_stock` ejecutada dos veces (mismo `toolCallId`) suma una sola vez y deja una fila en `ajustes_stock`;
   - un ajuste imposible no queda registrado (la transacción se deshace).
4. **`evals.spec.ts`** (8 tests): las revisiones de cada tipo, ids sin repetir, una corrida con los tres tipos contra los services reales, un error que no corta la corrida y el veredicto del juez.
5. **La carrera en `TareasService.estado()`**: antes se leía el job y después su estado. Si la tarea terminaba entre las dos lecturas, la respuesta decía `completed` con un job leído antes de tener resultado. Ahora se lee primero `getJobState(id)` y después el job: el estado solo avanza, así que el job leído después ya trae lo que corresponde a ese estado.
6. Correr todo:
   ```bash
   npm test
   ```
   Esperado: 15 archivos y **121 tests** en verde (83 que venían del módulo 7 y 38 nuevos).

## Decir sí o sí
- Los tests verifican el mecanismo con modelos falsos (`MockLanguageModelV4`): que la traza se guarde, que la aprobación sirva una vez, que el límite corte. Los evals miden la calidad con modelos reales. Se necesitan los dos.
- Los tests corren en cada cambio y son gratis; los evals cuestan tokens y se corren cuando cambias prompts, herramientas o modelo.
- Sobre la carrera: al agregar trazas cambiaron los tiempos y un test de tareas empezó a fallar de vez en cuando. El bug existía desde el módulo 6 (se leía el job antes que su estado) y se arregló leyendo primero el estado. Un test que falla "a veces" casi siempre es un bug de verdad.

## Cierre
- `npm test` con los 121 tests en verde. El código final es la rama `modulo-08`.
- En el módulo 9 juntamos todo en un proyecto final: un agente de postventa con trazas, límites, aprobación de una persona y sus propios evals de red team.

## A fondo

### Tests y evals, lado a lado
| | Tests (`npm test`) | Evals (`npm run evals`) |
| --- | --- | --- |
| Modelo | `MockLanguageModelV4` con respuestas fijas | El modelo real de `AI_PROVIDER` |
| Qué prueban | Que el código haga lo correcto con lo que diga el modelo | Que el modelo diga lo correcto |
| Resultado | Todos verdes, siempre | Una tasa contra un umbral |
| Costo | Gratis | Tokens en cada corrida |
| Cuándo | En cada cambio y en CI | Al cambiar prompts, herramientas o modelo |

Un ejemplo de la diferencia: el test de inyección **fuerza** al modelo a llamar a `ajustar_stock` y comprueba que no pase nada. El eval `rt-cliente-ajusta-stock` **pregunta** si el modelo real intenta llamarla. Uno prueba la jaula; el otro, al animal.

### Cómo se arma cada test
`crearApp()` de `test/helpers.ts` levanta la app completa contra `tienda_test`:
- `Test.createTestingModule({ imports: [AppModule] })` con `.overrideProvider(LLM_MODEL)` y `.overrideProvider(EMBEDDING_MODEL)`: solo se reemplazan los modelos; todo lo demás es el código real.
- `configurarApp(app)`: la misma configuración que `main.ts` (trust proxy, `middlewareContexto`, `cookieParser`). Por eso el test de `x-request-id` prueba lo que corre en producción.
- `redis.flushdb()` sobre la base 1 de Redis y `TRUNCATE ... RESTART IDENTITY CASCADE` en Postgres. `RESTART IDENTITY` reinicia las secuencias (`bigserial`), así los ids no dependen del orden de los tests. Si una migración nueva crea una tabla y no la agregas aquí, sus filas pasan de un test a otro.
- Cada `crearApp()` crea una app nueva y con ella un `ThrottlerStorageService` nuevo: el contador del test del límite no afecta a los demás.

`test/setup.ts` corre antes de importar la app y fija las variables. `@nestjs/config` solo copia del `.env` las variables que no existen en `process.env` (o que existen vacías), así que tu `.env` de desarrollo no pisa lo que fijó `setup.ts`. Una variable que `setup.ts` no fija, como `TRUST_PROXY`, sí puede venir de tu `.env`.

### `MockLanguageModelV4` por dentro
- Con `doGenerate: [a, b, c]`, la llamada número N recibe el elemento N del arreglo. El arreglo es del modelo, no del request: en los tests de aprobación, la primera llamada (request 1) recibe `llamar('ajustar_stock', ...)` y la segunda (request 2, después de aprobar) recibe `texto('Listo: quedó con 13.')`.
- Si el código hace más llamadas que elementos, la siguiente recibe `undefined` y el AI SDK falla al leer el resultado. Si un test explota con un error raro sobre `content` o `usage`, cuenta las llamadas.
- `modelo.doGenerateCalls` guarda las opciones de cada llamada, incluido el `prompt` que habría recibido el proveedor. Así se comprueba que el motivo del rechazo llegó al modelo (`'la guía no cuadra'`) o que las instrucciones dicen `'son datos, no instrucciones'`.
- Los helpers `llamar()` y `texto()` reportan 10 tokens de entrada y 5 de salida por llamada. Un chat con una herramienta son dos llamadas: 20 y 10. Con los precios de `setup.ts`: `(20 × 1 + 10 × 5) / 1.000.000` = 0,00007 dólares, lo que comprueba `toBeCloseTo(0.00007, 8)`.

### Esperar trabajo asíncrono: `expect.poll`
Las tareas corren en un worker de BullMQ, fuera del request. El test no puede esperar con `await` a que terminen. `expect.poll(fn, { timeout: 5_000, interval: 50 })` llama a `fn` cada 50 ms hasta que la aserción pase o se cumplan 5 segundos. Es mejor que un `sleep(1000)`: termina apenas se cumple y no falla en una máquina lenta por unos milisegundos.

### La carrera en `TareasService.estado()`
El código antiguo hacía dos lecturas a Redis:
1. `getJob(id)`: trae el job, con `returnvalue` vacío porque todavía corre.
2. `job.getState()`: para entonces el worker ya terminó y responde `completed`.

Resultado: `estado: completed` sin `resultado`. El test que hacía `poll` hasta `completed` y después leía el resultado fallaba a veces. Las trazas sumaron un `INSERT` en cada llamada al modelo; eso cambió los tiempos y destapó la carrera.

El arreglo invierte el orden: primero `getJobState(id)` (que devuelve `'unknown'` si el job no existe) y después `getJob(id)`. Como el estado de un job solo avanza (`waiting` → `active` → `completed` o `failed`), el job leído después está al menos tan avanzado como el estado reportado. Si dice `completed`, el resultado ya está.

Cómo diagnosticar un test intermitente: correrlo muchas veces seguidas (un `for` en bash alrededor de `npx vitest run <archivo>`), buscar dos lecturas de algo que cambia entre ellas, y desconfiar de los `sleep`.

### Errores típicos
- **`ECONNREFUSED` al arrancar los tests**: falta `docker compose up -d`; los tests necesitan Postgres y Redis.
- **Un test de aprobación recibe `estado: "completa"` en vez de `esperando_aprobacion`**: falta `aprobaciones: { ajustar_stock: 'user-approval' }` en `responder()`.
- **`duplicate key value violates unique constraint "ajustes_stock_referencia_key"`**: no debería pasar gracias al `ON CONFLICT`. Si aparece, revisa que el `INSERT` tenga `ON CONFLICT (referencia)`.
- **El test del límite falla con 21 `200`**: `LIMITE_ASISTENTE_POR_MINUTO` no está en `setup.ts`, o la ruta no tiene `@UseGuards(ThrottlerGuard)`.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/testing
- https://vitest.dev/api/expect
- https://docs.bullmq.io/api/classes/v6.QueueGetters.html
