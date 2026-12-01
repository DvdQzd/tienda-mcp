# Módulo 6 · Agentes en producción

Al terminar, el asistente recuerda la conversación sin gastar tokens de más, hace tareas largas en segundo plano con progreso visible, la vectorización sobrevive a caídas del proveedor y hay un tope diario de gasto. Código final: rama `modulo-06`, con 59 tests pasando. Duración total: unos 80 minutos.

> **Diagrama:** tareas en segundo plano con BullMQ. _(Pendiente: versión en Mermaid.)_

El cliente no espera al modelo: recibe un id al tiro y consulta el estado, que el worker va actualizando paso a paso.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [6.1 Qué cambia en producción](01-que-cambia-en-produccion.md) | 6 min | Ver los problemas que el módulo 4 no resolvía |
| [6.2 Redis y BullMQ en Nest](02-redis-y-bullmq-en-nest.md) | 8 min | Levantar las colas y conectarlas |
| [6.3 La vectorización pasa a una cola](03-la-vectorizacion-pasa-a-una-cola.md) | 12 min | Reintentos, deduplicación y escritura optimista |
| [6.4 Tareas largas](04-tareas-largas.md) | 12 min | Responder 202 y consultar el progreso después |
| [6.5 Reintentar o no reintentar](05-reintentar-o-no-reintentar.md) | 6 min | Por qué un agente que escribe no se reintenta solo |
| [6.6 Memoria de conversación](06-memoria-de-conversacion.md) | 12 min | Guardar y recuperar la conversación en Postgres |
| [6.7 La memoria cuesta](07-la-memoria-cuesta.md) | 8 min | Compactar el historial para no pagar dos veces |
| [6.8 Presupuesto diario](08-presupuesto-diario.md) | 8 min | Contar tokens y frenar antes de llamar al modelo |
| [6.9 Tests con colas](09-tests-con-colas.md) | 8 min | Probar workers, reintentos y tareas sin esperar de más |
