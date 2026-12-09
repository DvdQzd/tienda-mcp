# Presentaciones para grabar

Láminas de apoyo para los videos: abren y cierran cada lección y muestran los conceptos con diagramas. El código se muestra en el editor, no aquí. Cada lámina trae notas del orador en su `<aside>`.

| Carpeta | Para | Láminas | Artefacto |
| --- | --- | --- | --- |
| `video-mcp/` | Video gratis · Tu API NestJS como servidor MCP | 13 | https://claude.ai/artifact/6VH4Ket11S6g645LHj5bLj |
| `modulo-01/` | Módulo 1 · Cuándo usar IA en un backend | 27 | https://claude.ai/artifact/GWCLR9PEsMz1mFuY7ufMoL |

Son los archivos fuente de dos artefactos de Claude Slides (privados, solo los ve David):

- `deck.json`: orden de las láminas, secciones (una por lección) y fuentes.
- `deck.css`: el estilo compartido. `modulo-01` es una copia del de `video-mcp` con algunas clases extra (`.leccion-num`, `.columna`, `.fragment`).
- `slides/<id>.html`: una lámina por archivo, con un solo `<section>`.

La copia que se edita es el artefacto. Si cambias una lámina allá, vuelve a copiar sus archivos aquí; si la cambias aquí, publícala en el artefacto. Pendiente en `video-mcp/slides/cierre.html`: el link real en lugar de «[link al curso o a la lista de espera]».
