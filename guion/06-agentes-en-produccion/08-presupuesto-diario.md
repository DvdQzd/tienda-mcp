# 6.8 Presupuesto diario

> Módulo 6 · Agentes en producción · 8 min · código: rama `modulo-06`

- **En pantalla:** `UsoService` con el UPSERT atómico en `uso_diario`, `verificar()` antes de cada llamada y `PRESUPUESTO_TOKENS_DIARIO`. Demo: con el tope alcanzado, la API responde `429` sin llamar al modelo.
- **Decir sí o sí:** se verifica antes y se registra después, con lo que reporta el proveedor. `UsoService` es `@Optional()` en `LlmService` para seguir probándolo sin base de datos. La fecha es la del servidor de Postgres: configúrale la zona horaria de Chile.
