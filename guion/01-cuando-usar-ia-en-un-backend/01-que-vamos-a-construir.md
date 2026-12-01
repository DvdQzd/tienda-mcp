# 1.1 Qué vamos a construir

> Módulo 1 · Cuándo usar IA en un backend · 5 min · código: rama `modulo-01`

**Objetivo:** mostrar el proyecto terminado y el recorrido del curso, para que el alumno sepa adónde va.

## Antes de grabar
- La demo usa el proyecto **terminado**: rama `modulo-09`, en una carpeta aparte (por ejemplo `git worktree add ../tienda-final modulo-09`) para no mezclarla con la del curso.
- En esa carpeta: `npm install`, `docker compose up -d` (Postgres + pgvector y Redis) y un `.env` con proveedor real (`AI_PROVIDER`, `AI_MODEL` y su API key). Con `mock` las respuestas son de prueba y la demo pierde gracia.
- Sin `GITHUB_CLIENT_ID` el MCP queda sin login, y para una demo local basta. `npm run start:dev` y esperar la línea `MCP:      http://localhost:3000/mcp (sin autenticación: solo para desarrollo)`.
- Claude Code con el servidor ya agregado: `claude mcp add --transport http tienda http://localhost:3000/mcp`.
- Abiertos: una terminal con el curl listo, Claude Code y una lámina con el temario.

## En pantalla
1. Terminal, el asistente propio:
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Qué polerones grises tienen en L?"}'
   ```
   Mostrar la `respuesta` y los `pasos`: el modelo llamó herramientas que consultan el catálogo de verdad.
2. Claude Code: preguntar «¿Qué productos de la tienda tienen stock bajo?». Mostrar que llama a la tool `productos_stock_bajo` del servidor `tienda`.
3. Recalcar: los mismos datos por dos caminos, nuestro asistente y Claude vía MCP.
4. Lámina con el temario, una línea por módulo:
   | Módulo | Qué se lleva el alumno |
   | --- | --- |
   | 1 | Cuándo usar IA, la arquitectura y la configuración validada |
   | 2 | Una capa de LLM inyectable: cualquier proveedor detrás de `LlmService`, streaming y tests sin tokens |
   | 3 | Salida estructurada: de «polerón gris talla L por menos de 35 lucas» a filtros tipados con Zod |
   | 4 | Tool calling: el asistente consulta el catálogo y el stock por su cuenta |
   | 5a | Postgres + pgvector con TypeORM, y RAG sobre las políticas de la tienda |
   | 5b | Vectorizar la base que ya tienes y recomendar por necesidad («algo abrigado para el sur») |
   | 6 | Agentes en producción: memoria, tareas en segundo plano con BullMQ y tope de gasto |
   | 7 | MCP en producción: login con GitHub, roles y deploy con Docker |
   | 8 | Observabilidad, evals y seguridad: trazas, red team y aprobación humana |
   | 9 | Proyecto final: agente de postventa |
5. Mostrar las ramas en GitHub: `inicio`, `modulo-01` … `modulo-09`.

## Decir sí o sí
- Es **un solo proyecto**, `tienda-mcp`: la API NestJS de una tienda chilena de poleras y polerones, que crece módulo a módulo.
- Cada módulo tiene su rama con el código tal como queda al terminarlo. Si te pierdes, haces checkout de la rama del módulo anterior y sigues desde ahí.
- Puedes hacer todo el curso **sin API key**: desde el módulo 2 hay un modelo de prueba (`mock`), que además usan los tests. Con Claude, OpenAI o Gemini las respuestas son reales, y cambiar de uno a otro es tocar el `.env`.

## Cierre
- En esta lección no se toca código.
- Puente: «Antes de escribir una línea de IA, veamos dónde conviene usarla y dónde no».
