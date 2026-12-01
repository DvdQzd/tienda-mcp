# 5a.8 RAG en el asistente

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 10 min · código: rama `modulo-05a`

- **En pantalla:** `buscar_politicas` en `documentos.herramientas.ts` y en MCP, y las instrucciones nuevas: responder solo con los fragmentos y citar la fuente. Demo con el modelo real: "¿puedo cambiar la talla si lo compré en oferta?" responde "según la política de Cambios y devoluciones…".
- **Decir sí o sí:** RAG es tool calling con una herramienta de búsqueda; no hay magia nueva. Cuando la búsqueda no encuentra nada, la herramienta lo dice explícitamente (`encontrado: false`), y el modelo debe responder que no sabe en vez de inventar. El parámetro `pregunta` dice "reformulada si hace falta": el modelo puede convertir "Punta Arenas" en "zonas extremas".
