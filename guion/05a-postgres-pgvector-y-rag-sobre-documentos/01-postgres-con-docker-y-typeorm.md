# 5a.1 Postgres con Docker y TypeORM

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 12 min · código: rama `modulo-05a`

- **En pantalla:** `docker-compose.yml` con la imagen `pgvector/pgvector:pg16`, que crea las bases `tienda` y `tienda_test`. Después `opciones.ts`, con entidades y migraciones explícitas, `migrationsRun: true` y `synchronize: false`, y las dos migraciones en SQL.
- **Decir sí o sí:** el esquema lo definen las migraciones, nunca las entidades. `synchronize` puede borrar una columna en producción sin preguntar. Las clases de migración se listan a mano, así que funciona igual compilado y en los tests. `npm run migration:revert` y `migration:run` sobre `dist/`.
