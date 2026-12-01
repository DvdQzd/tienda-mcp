# 5b.6 Cambiar de modelo

> Módulo 5b · Vectorizar tu base de datos existente · 6 min · código: rama `modulo-05b`

- **En pantalla:** `embedding_modelo` y `GET /productos/vectorizacion`. Demo: se cambia `EMBEDDINGS_PROVIDER`, todo vuelve a quedar pendiente y las políticas se re-indexan solas al arrancar.
- **Decir sí o sí:** comparar vectores de modelos distintos no tiene sentido, aunque tengan la misma dimensión. Antes de cambiar de modelo, estima el costo: cantidad de filas por tamaño del texto.
