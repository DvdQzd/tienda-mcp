# 6.5 Reintentar o no reintentar

> Módulo 6 · Agentes en producción · 6 min · código: rama `modulo-06`

- **En pantalla:** `attempts: 1` en las tareas, comparado con `attempts: 5` en la vectorización.
- **Decir sí o sí:** vectorizar dos veces el mismo producto da el mismo resultado (es idempotente). Un agente que ya ajustó el stock y falla en el último paso, si se reintenta, lo ajusta de nuevo. Los reintentos seguros ocurren adentro, en cada llamada al modelo (`maxRetries`).
