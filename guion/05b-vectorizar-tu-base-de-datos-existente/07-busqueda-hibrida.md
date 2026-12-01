# 5b.7 Búsqueda híbrida

> Módulo 5b · Vectorizar tu base de datos existente · 10 min · código: rama `modulo-05b`

- **En pantalla:** `ProductosVectorizacion.buscar()`, con `WHERE` para talla, precio y stock, `ORDER BY embedding <=> :vector`, y el agrupado por línea de producto para no devolver ocho tallas del mismo polerón.
- **Decir sí o sí:** el SQL filtra lo exacto y pgvector ordena por significado, en una sola consulta. Ojo: con filtros muy selectivos, un índice HNSW puede devolver menos resultados de los pedidos; vale la pena revisar en la documentación de pgvector cómo maneja la búsqueda filtrada la versión que uses.
