# 5a.2 Los productos pasan a la base

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 12 min · código: rama `modulo-05a`

- **En pantalla:** `producto.entity.ts`, el service con el repositorio (`find`, `LessThanOrEqual`, query builder con `unaccent`) y el seed que carga el catálogo si la tabla está vacía.
- **Decir sí o sí:** REST, MCP y las herramientas del asistente solo cambiaron para agregar `await`. Es el beneficio de la arquitectura del módulo 1: la lógica vive en un solo lugar. `unaccent` hace que "basica" encuentre "básica".
