# 5a.5 Fragmentar documentos

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 8 min · código: rama `modulo-05a`

- **En pantalla:** `fragmentar.ts` aplicado a `cambios-y-devoluciones.md`, y el resultado: un fragmento por sección, cada uno empezando con "Cambios y devoluciones — Productos en oferta".
- **Decir sí o sí:** un párrafo suelto como "Tienes 30 días" no dice de qué habla. El encabezado le da contexto al embedding y al modelo. Fragmentar mal es la causa número uno de un RAG que responde mal.
