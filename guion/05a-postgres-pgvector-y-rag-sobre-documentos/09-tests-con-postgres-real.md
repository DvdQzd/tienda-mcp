# 5a.9 Tests con Postgres real

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 8 min · código: rama `modulo-05a`

- **En pantalla:** `test/setup.ts`, que apunta a `tienda_test` antes de importar la app, `test/helpers.ts` (`crearApp` con truncate, seed e indexación) y `fileParallelism: false`. Después `npm test` con los 38 tests en verde.
- **Decir sí o sí:** mockear el repositorio habría escondido los bugs que importan (el SQL, el CHECK, la carrera del stock). La base es real; lo único falso son los modelos de IA.
