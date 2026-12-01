# 5a.4 Qué es un embedding

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 8 min · código: rama `modulo-05a`

- **En pantalla:** un esquema con frases como puntos en el espacio ("¿cuánto demora el envío?" cerca de "plazos de despacho", lejos de "cuidado de prendas"). Después `EmbeddingsService` con `embed` y `embedMany`.
- **Decir sí o sí:** Anthropic no ofrece embeddings, así que el chat puede ser Claude y los embeddings OpenAI o Gemini (`EMBEDDINGS_PROVIDER` es independiente). La dimensión (768) está fija en la columna y se le pide al proveedor con `dimensions`. Cambiar de modelo de embeddings obliga a re-vectorizar todo; eso es el módulo 5b.
