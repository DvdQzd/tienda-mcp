# 9.7 Avisar al cliente en segundo plano

> Módulo 9 · Proyecto final: agente de postventa · 8 min · código: rama `modulo-09`

- **En pantalla:** la cola `notificaciones`, `procesador-notificaciones.ts` con sus plantillas y la tabla `notificaciones`. Demo: crear y aprobar una solicitud y ver los dos correos en la tabla.
- **Decir sí o sí:** no todo necesita IA: un aviso de estado con plantilla es más barato, más rápido y nunca dice algo indebido. El correo no se duplica por dos lados: un `jobId` fijo por solicitud y evento en BullMQ, y una referencia única en la tabla por si el worker reintenta después de guardar. En producción se cambia el insert por el proveedor de correo y el resto queda igual.
