# Módulo 6 · Agentes en producción

Al terminar, el asistente recuerda la conversación sin gastar tokens de más, hace tareas largas en segundo plano con progreso visible, la vectorización sobrevive a caídas del proveedor y hay un tope diario de gasto. Código final: rama `modulo-06` (parte de `modulo-05b`), con 74 tests pasando (61 del módulo 5b + 13 nuevos). Duración total: unos 80 minutos.

## Tareas en segundo plano con BullMQ

```mermaid
sequenceDiagram
    autonumber
    actor C as Cliente
    participant API as TareasController
    participant R as Redis (cola tareas-agente)
    participant W as ProcesadorTareas (worker)
    participant M as Modelo y herramientas

    C->>API: POST /asistente/tareas con la pregunta
    API->>API: uso.verificar() (con el día gastado responde 429)
    API->>R: cola.add('conversar', pregunta y equipo) con jobId uuid y attempts 1
    API-->>C: 202 con id y estado waiting
    R->>W: el worker toma el job (hasta 2 a la vez)
    par El worker trabaja
        loop hasta 10 pasos o 2 minutos
            W->>M: llm.conversar() pide la siguiente herramienta
            M-->>W: llamada a herramienta y su resultado
            W->>R: job.updateProgress(pasos)
        end
        W->>R: resultado (completed) o motivo del error (failed)
    and El cliente consulta cuando quiere
        C->>API: GET /asistente/tareas/:id
        API->>R: getJob(id) y getState()
        API-->>C: estado, pasos, y resultado o error
    end
    Note over R: el job se guarda unas 24 horas y después el GET responde 404
```

El cliente no espera al modelo: recibe un id al tiro y consulta el estado, que el worker va actualizando paso a paso.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [6.1 Qué cambia en producción](01-que-cambia-en-produccion.md) | 6 min | Ver lo que el asistente todavía no resuelve |
| [6.2 Redis y BullMQ en Nest](02-redis-y-bullmq-en-nest.md) | 8 min | Levantar Redis y registrar las colas |
| [6.3 La vectorización pasa a una cola](03-la-vectorizacion-pasa-a-una-cola.md) | 12 min | Reintentos, deduplicación y escritura optimista |
| [6.4 Tareas largas](04-tareas-largas.md) | 12 min | Responder 202 y consultar el progreso después |
| [6.5 Reintentar o no reintentar](05-reintentar-o-no-reintentar.md) | 6 min | Por qué un agente que escribe no se reintenta solo |
| [6.6 Memoria de conversación](06-memoria-de-conversacion.md) | 12 min | Guardar y recuperar la conversación en Postgres |
| [6.7 La memoria cuesta](07-la-memoria-cuesta.md) | 8 min | Compactar el historial para no pagar dos veces |
| [6.8 Presupuesto diario](08-presupuesto-diario.md) | 10 min | Contar tokens y frenar antes de llamar al modelo |
| [6.9 Tests con colas](09-tests-con-colas.md) | 8 min | Probar workers, reintentos y tareas sin esperar de más |

## Conceptos del módulo

**Prerrequisitos:** el módulo 5b (vectorización por eventos y backfill), el loop de herramientas con `generateText` del módulo 4, y saber qué es un provider y un módulo global en Nest. No hace falta saber Redis.

- Estado fuera del proceso (6.1): todo lo que debe sobrevivir a un reinicio vive en Postgres (memoria y gasto) o en Redis (jobs), nunca solo en la memoria de Node.
- Redis y BullMQ (6.2): Redis guarda cada job en un hash y sus estados en listas y sorted sets (`bull:<cola>:wait`, `:active`, `:completed`…). BullMQ cambia de estado con scripts Lua atómicos.
- Queue, Worker y `@nestjs/bullmq` (6.2, 6.3, 6.4): `registerQueue` crea los productores que se inyectan con `@InjectQueue`. `@Processor` más `WorkerHost` crea un worker por proceso, con su `concurrency`.
- Apagado ordenado (6.2): `app.enableShutdownHooks()` en `main.ts` hace que Ctrl+C o `SIGTERM` cierren primero los workers, esperando sus jobs, y después Redis y Postgres.
- Conexión a Redis (6.2): `maxRetriesPerRequest: null` para que los workers esperen a Redis en vez de fallar, `rediss://` para TLS, la db en la ruta de la URL, y usuario y clave decodificados con `decodeURIComponent`.
- `usarCola` (6.2): con Redis caído, encolar espera. El tope de 2 s responde 503 en vez de dejar el request colgado.
- Reintentos con backoff (6.3): `attempts: 5` y `backoff` exponencial de 2 s esperan 2, 4, 8 y 16 s entre intentos.
- Deduplicación (6.3): `deduplication` con `keepLastIfActive` deja como mucho un job activo y uno esperando por producto.
- Escritura optimista (6.3): el `UPDATE` exige que el texto siga igual; si cambió, el vector viejo se descarta.
- Tareas en segundo plano (6.4): `202 Accepted` con un id, progreso con `job.updateProgress` y consulta con `getJob` y `getState`.
- `jobId` aleatorio (6.4): un uuid en vez del contador 1, 2, 3 evita que alguien lea tareas ajenas.
- At least once e idempotencia (6.5): BullMQ puede correr un job más de una vez; solo se reintenta lo que da igual repetir.
- Jobs stalled (6.5): si el worker muere, el lock expira y BullMQ reencola el job; `maxStalledCount: 0` lo deja `failed`.
- Memoria de conversación (6.6): la conversación completa, con llamadas y resultados de herramientas, se guarda en `mensajes` (`jsonb`) y se reenvía en cada pregunta.
- Ventana de memoria (6.6): los últimos 20 mensajes, empezando siempre en un mensaje del usuario.
- Compactación (6.7): los resultados de herramientas de turnos anteriores se reemplazan por una nota al leer; en la base queda todo.
- Presupuesto diario (6.8): `verificar()` antes de cada llamada y `registrar()` después con un UPSERT atómico en `uso_diario`; al tope responde 429. Es un tope blando.
- Tests de integración con colas (6.9): Redis real en la db 1, `flushdb()` entre tests y `vi.waitFor` en vez de esperas fijas.
