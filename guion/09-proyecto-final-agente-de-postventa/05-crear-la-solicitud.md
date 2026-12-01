# 9.5 Crear la solicitud

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

- **En pantalla:** `solicitar()`: buscar el pedido, evaluar, revisar si ya hay una pendiente, guardar y encolar el aviso. Mostrar cómo se maneja el error `23505` del índice único cuando llegan dos solicitudes a la vez.
- **Decir sí o sí:** si la política no lo permite, no se crea nada y la herramienta devuelve la razón y la alternativa para que el modelo las explique. Pedir dos veces no duplica: devuelve la solicitud que ya existe.
