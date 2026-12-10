# Módulo 8 · Observabilidad, evals y seguridad

Al terminar, cada llamada al modelo deja una traza con su request id, costo y duración (sin datos personales), el equipo tiene un resumen en `/observabilidad`, hay un set de evals con casos de red team que se corre con `npm run evals`, los ajustes de stock esperan la aprobación de una persona y el asistente tiene un límite de preguntas por minuto y por IP. Punto de partida: rama `modulo-07`. Código final: rama `modulo-08`, con 121 tests pasando (38 nuevos). Duración total: unos 91 minutos.

**Aprobación humana antes de ajustar stock.**

```mermaid
sequenceDiagram
  autonumber
  participant E as Equipo
  participant A as /asistente/chat
  participant M as Modelo
  E->>A: «Llegaron 10 POL-NEG-M» (con x-staff-key)
  A->>M: conversación + herramientas
  M-->>A: llama a ajustar_stock
  A-->>E: estado esperando_aprobacion + pendientes
  Note over E,A: el stock no cambia
  E->>A: aprobaciones con aprobar = true (todas las pendientes juntas)
  A->>A: la API ejecuta ajustar_stock
  A->>M: resultado al modelo
  M-->>A: «Listo: quedó con 13»
  A-->>E: respuesta final (estado completa)
```

Entre los pasos 4 y 5 el stock no cambia: la conversación queda guardada con la solicitud pendiente. En el paso 5 la API revisa que la aprobación venga con la clave del equipo (si no, 403) y que cada solicitud exista, nadie la haya respondido y vengan todas las pendientes (si no, 409). El ajuste queda registrado en `ajustes_stock` con el id de la llamada, así que la misma llamada nunca suma dos veces. Si el equipo rechaza, en el paso 6 la herramienta no se ejecuta y el modelo recibe el motivo en vez del resultado. En las tareas en segundo plano no hay paso 4: la herramienta se rechaza sola.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [8.1 Qué pasa cuando nadie mira](01-que-pasa-cuando-nadie-mira.md) | 5 min | Las tres preguntas para operar un asistente |
| [8.2 Una traza por llamada al modelo](02-una-traza-por-llamada-al-modelo.md) | 12 min | `trazas_llm` y el request id que une todo |
| [8.3 Cuánto cuesta y cuánto tarda](03-cuanto-cuesta-y-cuanto-tarda.md) | 8 min | Precio por token y `/observabilidad/resumen` |
| [8.4 Datos personales fuera de las trazas](04-datos-personales-fuera-de-las-trazas.md) | 6 min | Redactar y guardar poco |
| [8.5 Evals: casos que sabemos juzgar](05-evals-casos-que-sabemos-juzgar.md) | 12 min | Políticas, filtros y agente con revisiones con nombre |
| [8.6 Un modelo que evalúa a otro](06-un-modelo-que-evalua-a-otro.md) | 8 min | LLM como juez y sus límites |
| [8.7 Inyección de prompts](07-inyeccion-de-prompts.md) | 12 min | Por qué la defensa es la arquitectura y no un filtro |
| [8.8 Una persona antes de cambiar datos](08-una-persona-antes-de-cambiar-datos.md) | 14 min | Aprobar o rechazar todo junto, una sola vez, con ajustes idempotentes |
| [8.9 Límites contra el abuso](09-limites-contra-el-abuso.md) | 6 min | Un solo contador por IP para todo lo que usa el modelo |
| [8.10 Tests del módulo](10-tests-del-modulo.md) | 8 min | Mecanismo con modelos falsos, calidad con evals |

## Para grabar
- Se puede grabar con `AI_PROVIDER=mock` en 8.1–8.4, 8.5 (salvo el paso 7, que repite los evals con el modelo real), 8.9 y 8.10. Las lecciones 8.6, 8.7 (paso en vivo y evals de red team) y 8.8 necesitan un proveedor real.
- Siempre con `docker compose up -d`: las trazas van a Postgres, y los evals y los tests levantan la app completa (Redis incluido).
- Para los `curl` con clave: `export STAFF_API_KEY=...` con el mismo valor del `.env` (16 caracteres o más).

## Guardrails: las capas de defensa del proyecto
«Guardrails» (barandas) es el nombre que usa la industria para los controles que rodean a un modelo: revisan lo que entra, limitan lo que puede hacer y revisan lo que sale. El principio del curso es que el prompt no es una barrera. La barrera es lo que el modelo no puede hacer aunque lo intente.

Las capas reales del proyecto:

- **Mínimo privilegio (4.7)**: el modelo recibe `ajustar_stock` solo si el request trae la clave del equipo en `x-staff-key`.
- **Login y roles en MCP (módulo 7)**: OAuth con GitHub (7.2 a 7.4) y `@ToolRoles` para que solo el equipo vea y use `ajustar_stock` (7.5).
- **Validación con Zod**: la entrada de cada herramienta se valida antes de `execute` (4.2, 4.5), y los bodies de los endpoints, con `ZodValidationPipe` (2.4).
- **Límite de pasos (4.3, 4.6)**: `stopWhen` corta el loop en 5 pasos por defecto, y la respuesta avisa si quedó cortada.
- **Presupuesto diario (6.8)**: al llegar a `PRESUPUESTO_TOKENS_DIARIO`, la API responde 429 sin llamar al modelo.
- **Datos personales fuera de las trazas (8.4)**: `redactar` tapa email, tarjeta, RUT y celular antes de guardar.
- **Evals y red team (8.5 a 8.7, 9.9)**: casos que sabemos juzgar, un modelo juez y casos `rt-` que intentan romper al asistente.
- **Inyección de prompts (8.7)**: un test con un modelo que sí cae prueba que igual no puede hacer daño.
- **Aprobación humana (8.8)**: con `toolApproval`, `ajustar_stock` queda pendiente hasta que una persona lo apruebe.
- **Límite por IP (8.9)**: un solo contador `ia:<ip>` para todo lo que usa el modelo.
- **Verificación del cliente en código (9.3)**: un pedido solo se ve con su número y el correo de la compra.
- **Reglas de negocio en código (9.4)**: `evaluarSolicitud`, en `reglas.ts`, decide si corresponde un cambio o una devolución. El modelo solo la explica.

Lo que el proyecto no tiene: un clasificador de moderación que revise el contenido de entradas y salidas. Existen servicios para eso, como el endpoint de moderación de OpenAI. Si tu caso lo pide, es una capa más, no un reemplazo.

## Conceptos del módulo
Prerrequisitos: `LlmService` y sus cuatro métodos (módulos 2 y 3), herramientas y loop con `stopWhen` (módulo 4), Postgres, TypeORM, embeddings y el `UPDATE` atómico de stock (módulo 5a), tareas con BullMQ, memoria de conversación y presupuesto diario (módulo 6) y la clave del equipo `x-staff-key`. Ayuda conocer SQL con `GROUP BY` y el ciclo de vida de un request en Nest (middleware, guards, pipes).

- **Observabilidad (8.1, 8.2)**: poder responder qué hizo el asistente sin agregar código cada vez. Aquí: una fila en `trazas_llm` por llamada al modelo, más una línea de log con el mismo request id.
- **Punto único de instrumentación (8.1, 8.2)**: todo pasa por `LlmService`, así que se mide en un solo lugar (`iniciarTraza`).
- **Request id con `AsyncLocalStorage` (8.2)**: `middlewareContexto` guarda `{ requestId, origen }` para todo el request; las tareas y los evals abren su propio contexto con `contexto.ejecutar()`.
- **Costo por llamada (8.3)**: `(entrada × precio de entrada + salida × precio de salida) / 1.000.000`, con precios del `.env`; `null` si falta un precio. Se fija al guardar.
- **Percentiles p50 y p95 (8.3)**: mediana y cola lenta de `duracion_ms`, con `percentile_cont` en `/observabilidad/resumen`.
- **Redacción y minimización (8.4)**: regex que tapan email, tarjeta, RUT y celular antes de guardar, y solo 200 caracteres de vista previa.
- **Evals (8.5)**: casos con una respuesta que sabemos juzgar, en tres tipos (`politicas`, `filtros`, `agente`), con revisiones con nombre, reporte JSON y `--umbral` para CI.
- **LLM como juez (8.6)**: otra llamada al modelo con un criterio y salida estructurada (`razon` y `cumple`); útil para comparar versiones, con límites conocidos.
- **Inyección de prompts (8.7)**: directa o indirecta; la defensa real es que el modelo no pueda hacer daño aunque caiga (mínimo privilegio, aprobación, evals de red team).
- **Aprobación humana con `toolApproval` (8.8)**: `'user-approval'` deja `ajustar_stock` pendiente; `'denied'` lo rechaza solo en las tareas; las pendientes se responden todas juntas.
- **Idempotencia (8.8)**: `ajustes_stock.referencia` única con el `toolCallId` y `ON CONFLICT DO NOTHING`: la misma llamada nunca suma dos veces. En MCP la llave es la `claveIdempotencia` opcional que manda el cliente.
- **Límite por IP (8.9)**: `@nestjs/throttler` con un solo contador `ia:<ip>` para todo lo que usa el modelo, y `TRUST_PROXY` para leer bien la IP detrás de un proxy.
- **Tests de mecanismo vs evals de calidad (8.10)**: `MockLanguageModelV4` fuerza el peor caso de forma determinista; los evals miden al modelo real.
