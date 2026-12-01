# Módulo 5a · Postgres, pgvector y RAG sobre documentos

Al terminar, los productos viven en Postgres con TypeORM y migraciones, el stock se ajusta sin carreras, y el asistente responde preguntas sobre las políticas de la tienda citando el documento. Código final: rama `modulo-05a`, con 38 tests pasando contra Postgres real. Duración total: unos 85 minutos.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [5a.1 Postgres con Docker y TypeORM](01-postgres-con-docker-y-typeorm.md) | 12 min | Levantar la base y definir el esquema con migraciones |
| [5a.2 Los productos pasan a la base](02-los-productos-pasan-a-la-base.md) | 12 min | Cambiar el service a TypeORM sin tocar REST, MCP ni las tools |
| [5a.3 Ajustes de stock sin carreras](03-ajustes-de-stock-sin-carreras.md) | 8 min | Un UPDATE atómico y un CHECK en la tabla |
| [5a.4 Qué es un embedding](04-que-es-un-embedding.md) | 8 min | Entender vectores, distancia coseno y por qué es otro proveedor |
| [5a.5 Fragmentar documentos](05-fragmentar-documentos.md) | 8 min | Cortar por secciones y darle contexto a cada pedazo |
| [5a.6 Indexar](06-indexar.md) | 10 min | Vectorizar y guardar en una transacción, con índice HNSW |
| [5a.7 Buscar por similitud](07-buscar-por-similitud.md) | 10 min | Consultar con `<=>` y descartar lo irrelevante |
| [5a.8 RAG en el asistente](08-rag-en-el-asistente.md) | 10 min | La herramienta `buscar_politicas` y las respuestas que citan su fuente |
| [5a.9 Tests con Postgres real](09-tests-con-postgres-real.md) | 8 min | Una base de tests que parte siempre igual |
