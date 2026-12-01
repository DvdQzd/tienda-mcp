# 6.2 Redis y BullMQ en Nest

> Módulo 6 · Agentes en producción · 8 min · código: rama `modulo-06`

- **En pantalla:** Redis en `docker-compose.yml`, `ColasModule` (global) con `BullModule.forRootAsync` y las dos colas: `vectorizacion` y `tareas-agente`.
- **Decir sí o sí:** BullMQ 6 trae `ioredis` como dependencia opcional: hay que instalarlo aparte o la app no arranca (me pasó al escribir el módulo). `maxRetriesPerRequest: null` es obligatorio para los workers.
