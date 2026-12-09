# Presentaciones para grabar

Láminas de apoyo para los videos: abren y cierran cada lección y muestran los conceptos con diagramas. El código se muestra en el editor, no aquí. Cada lámina trae notas del orador en su `<aside>`.

| Carpeta | Para | Láminas | Artefacto |
| --- | --- | --- | --- |
| `video-mcp/` | Video gratis · Tu API NestJS como servidor MCP | 13 | https://claude.ai/artifact/6VH4Ket11S6g645LHj5bLj |
| `modulo-01/` | Módulo 1 · Cuándo usar IA en un backend | 27 | https://claude.ai/artifact/GWCLR9PEsMz1mFuY7ufMoL |
| `modulo-02/` | Módulo 2 · Una capa de LLM inyectable | 33 | https://claude.ai/artifact/44Pstvk6SSqzBq5og1GKqi |
| `modulo-03/` | Módulo 3 · Salida estructurada | 30 | https://claude.ai/artifact/Tg3bfEjfZuPr7KYpPtxBUu |
| `modulo-04/` | Módulo 4 · Tool calling | 34 | https://claude.ai/artifact/LTM5GDKb6r315F177XUWvZ |
| `modulo-05a/` | Módulo 5a · Postgres, pgvector y RAG sobre documentos | 33 | https://claude.ai/artifact/PbSsdP8MKUuhBkwdvoJPLQ |
| `modulo-05b/` | Módulo 5b · Vectorizar tu base de datos existente | 35 | https://claude.ai/artifact/6gujH9YfbP8sZwcr1Szo51 |
| `modulo-06/` | Módulo 6 · Agentes en producción | 35 | https://claude.ai/artifact/S9qmYn9tsTkrQJCiFFqDqb |
| `modulo-07/` | Módulo 7 · MCP en producción | 34 | https://claude.ai/artifact/Y2szqets1FoAgKnLv8Q5Rn |
| `modulo-08/` | Módulo 8 · Observabilidad, evals y seguridad | 35 | https://claude.ai/artifact/NCWe3aSiUbapjUH6PcUULW |

Son los archivos fuente de artefactos de Claude Slides (privados, solo los ve David):

- `deck.json`: orden de las láminas, secciones (una por lección) y fuentes.
- `deck.css`: el estilo compartido. `modulo-01` es una copia del de `video-mcp` con algunas clases extra (`.leccion-num`, `.columna`, `.fragment`); los módulos siguientes copian el de `modulo-01` sin cambios.
- `slides/<id>.html`: una lámina por archivo, con un solo `<section>`.

La copia que se edita es el artefacto. Si cambias una lámina allá, vuelve a copiar sus archivos aquí; si la cambias aquí, publícala en el artefacto. Pendiente en `video-mcp/slides/cierre.html`: el link real en lugar de «[link al curso o a la lista de espera]».
