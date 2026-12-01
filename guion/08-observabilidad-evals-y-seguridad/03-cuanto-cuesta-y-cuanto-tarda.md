# 8.3 Cuánto cuesta y cuánto tarda

> Módulo 8 · Observabilidad, evals y seguridad · 8 min · código: rama `modulo-08`

- **En pantalla:** `PRECIO_ENTRADA_USD_MILLON` y `PRECIO_SALIDA_USD_MILLON` en el `.env`, y `GET /observabilidad/resumen?dias=7` con llamadas, errores, latencia p50/p95 y costo por origen, más las herramientas más usadas.
- **Decir sí o sí:** el precio se copia de la página del proveedor y cambia con el tiempo: por eso es configuración y no código. Sin precio, el costo queda vacío, que es mejor que un número inventado. Hay que mirar el p95 y no el promedio: los usuarios sufren las respuestas lentas, no la media.
