# Módulo 6 · Agentes en producción

Al terminar, el asistente recuerda la conversación sin gastar tokens de más, hace tareas largas en segundo plano con progreso visible, la vectorización sobrevive a caídas del proveedor y hay un tope diario de gasto. Código final: rama `modulo-06` (parte de `modulo-05b`), con 62 tests pasando (53 del módulo 5b + 9 nuevos). Duración total: unos 80 minutos.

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
