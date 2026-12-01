# 9.2 Pedidos en la base

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

- **En pantalla:** la migración `1764540000005-postventa.ts`, las entidades `Pedido` e `ItemPedido` con su relación, y `pedidos.seed.ts` con los cuatro pedidos de demo, cada uno un caso de la política (dentro de plazo, en oferta, fuera de plazo y en camino).
- **Decir sí o sí:** las fechas de entrega se siembran relativas al día de hoy para que el demo funcione cualquier día. La regla de una sola solicitud pendiente por pedido vive en la base (índice único parcial): se cumple aunque lleguen dos solicitudes al mismo tiempo.
