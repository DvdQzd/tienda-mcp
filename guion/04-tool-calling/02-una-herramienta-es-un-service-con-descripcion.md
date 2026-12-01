# 4.2 Una herramienta es un service con descripción

> Módulo 4 · Tool calling · 10 min · código: rama `modulo-04`

- **En pantalla:** `productos.herramientas.ts`, con `DEFINICIONES` (descripción y schema) y `tool({ description, inputSchema, execute })`. Después, el controlador MCP refactorizado para usar las mismas definiciones.
- **Decir sí o sí:** una sola fuente de verdad para el asistente y MCP; si cambias una descripción, cambia en los dos. El `execute` solo llama al service: la lógica no se duplica.
