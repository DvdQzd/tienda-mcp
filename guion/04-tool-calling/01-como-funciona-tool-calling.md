# 4.1 Cómo funciona tool calling

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

- **En pantalla:** el diagrama del loop, construido paso a paso.
- **Decir sí o sí:** el modelo nunca ejecuta nada. Responde «quiero llamar `consultar_stock` con este SKU», tu código la ejecuta y le devuelve el resultado. Cada vuelta es una llamada más al modelo, y por lo tanto más costo y más latencia.
