# 9.3 Verificar al cliente en el código

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

- **En pantalla:** `buscarPedido()` en `PostventaService` y `consultar_pedido` en `postventa.herramientas.ts`. Demo: el mismo pedido con el correo correcto y con uno incorrecto.
- **Decir sí o sí:** la verificación está en el código, no en las instrucciones: aunque el modelo quiera, la herramienta no entrega un pedido ajeno. El mensaje es el mismo si el pedido no existe o si el correo no coincide, para que nadie pueda adivinar números de pedido. El resumen que recibe el modelo no incluye el correo.
