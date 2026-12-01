# 5b.4 Backfill por lotes

> Módulo 5b · Vectorizar tu base de datos existente · 12 min · código: rama `modulo-05b`

- **En pantalla:** `ProductosVectorizacion.backfill()` y `npm run vectorizar -- 3`, que muestra los lotes uno a uno. Demo: se corta a la mitad, lo vectorizado queda guardado, y la siguiente corrida sigue desde donde quedó.
- **Decir sí o sí:** se pagina por llave (`sku > último`), no con OFFSET, que se salta filas si la tabla cambia durante el proceso. Cada lote va en su propia transacción y la llamada al proveedor queda fuera de ella. "Pendiente" se define en SQL (sin vector, o con otro modelo), así que el proceso es idempotente: correrlo dos veces no cuesta el doble. Con millones de filas va en un script (`createApplicationContext`), no en un request HTTP; al arrancar corre en segundo plano solo si `VECTORIZAR_AL_ARRANCAR=true`.
