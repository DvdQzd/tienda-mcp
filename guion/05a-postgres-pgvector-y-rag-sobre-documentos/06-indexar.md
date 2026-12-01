# 5a.6 Indexar

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 10 min · código: rama `modulo-05a`

- **En pantalla:** `DocumentosService.indexar()`, que vectoriza fuera de la transacción y dentro hace el upsert del documento, borra los fragmentos viejos e inserta los nuevos. Después la migración con el índice `hnsw (embedding vector_cosine_ops)`.
- **Decir sí o sí:** la llamada al proveedor queda fuera de la transacción, para no tener la base bloqueada mientras se espera a una API. TypeORM no sabe declarar un índice HNSW con decoradores, y por eso va en la migración. Re-indexar cuesta tokens, así que `POST /documentos/indexar` es solo para el equipo.
