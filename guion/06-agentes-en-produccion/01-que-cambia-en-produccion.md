# 6.1 Qué cambia en producción

> Módulo 6 · Agentes en producción · 6 min · código: rama `modulo-06`

- **En pantalla:** una lista de lo que el módulo 4 deja abierto: una pregunta de varios pasos deja al cliente esperando, si el proveedor falla no se reintenta, el asistente no recuerda la pregunta anterior, y nadie controla cuánto se gasta.
- **Decir sí o sí:** un agente es código que llama a un servicio externo lento, caro y que a veces falla. Se trata con las mismas herramientas que cualquier integración seria: colas, reintentos, persistencia y límites.
