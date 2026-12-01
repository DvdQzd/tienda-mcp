# 7.1 Qué falta para producción

> Módulo 7 · MCP en producción · 5 min · código: rama `modulo-07`

- **En pantalla:** el servidor del video 1 expuesto con un túnel: cualquiera con la URL ve el catálogo. Y `ajustar_stock` todavía no está en MCP porque no hay forma de saber quién la pide.
- **Decir sí o sí:** la especificación de MCP define cómo autenticar con OAuth 2.1, y los clientes como Claude ya lo implementan. No hay que inventar nada: hay que cumplir el estándar.
