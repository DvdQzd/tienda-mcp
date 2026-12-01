# 6.6 Memoria de conversación

> Módulo 6 · Agentes en producción · 12 min · código: rama `modulo-06`

- **En pantalla:** la migración con `conversaciones` y `mensajes` (jsonb), `ConversacionesService` y el chat con `conversacionId`. Demo: "¿tienen polerones grises?" y después "¿y en talla L?".
- **Decir sí o sí:** el modelo no recuerda nada; la memoria es lo que tú le mandas en cada llamada. Se guarda todo lo que pasó, incluidas las llamadas a herramientas y sus resultados. En el AI SDK 7 cada paso trae sus propios mensajes (`steps[].response.messages`). La ventana empieza siempre en un mensaje del usuario, porque cortar entre una llamada a herramienta y su resultado rompe la conversación.
