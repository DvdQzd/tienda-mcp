# 5b.3 La migración

> Módulo 5b · Vectorizar tu base de datos existente · 8 min · código: rama `modulo-05b`

- **En pantalla:** la migración que agrega `embedding`, `embedding_hash` y `embedding_modelo` a `productos` (todas NULL), el índice HNSW y `embedding_modelo` en `documentos`.
- **Decir sí o sí:** las columnas nacen vacías, así que la migración es instantánea y no bloquea la tabla; el trabajo pesado va después, en el backfill. Las columnas son `select: false`: un listado de productos no debe arrastrar 768 números por fila. Y nunca edites una migración que ya corrió: crea una nueva. Mientras escribía este módulo edité una ya aplicada, y la app no arrancó porque la base no tenía la columna nueva.
