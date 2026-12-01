# 5a.8 RAG en el asistente

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 10 min · código: rama `modulo-05a`

**Objetivo:** darle al asistente y al servidor MCP la herramienta `buscar_politicas`, y que las respuestas citen la política de donde salen.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 5a.7.
- `docker compose up -d` y políticas indexadas.
- `.env` con un modelo de chat real (`AI_PROVIDER`, `AI_MODEL` y su API key). Los embeddings pueden seguir en `mock`; si usas un proveedor real, re-indexa antes de grabar.
- Ojo: con `AI_PROVIDER=mock` el asistente siempre llama a la primera herramienta (`buscar_productos`), así que esta demo necesita un modelo real.
- MCP Inspector a mano: `npm run inspector`.
- Archivos abiertos: `src/asistente/asistente.controller.ts`, `src/asistente/asistente.module.ts`, `src/documentos/documentos.module.ts`.

## En pantalla
1. Crea `src/documentos/documentos.herramientas.ts`:
   - `DEFINICION_BUSCAR_POLITICAS`: una descripción que nombra los temas (despacho, cambios y devoluciones, cuidado, tallas y medios de pago) y un schema con `pregunta` (mínimo 3 caracteres, "reformulada si hace falta").
   - `DocumentosHerramientas.paraAiSdk()` con `buscar_politicas`: si no hay resultados devuelve `{ encontrado: false, fragmentos: [] }`; si hay, `{ encontrado: true, fragmentos: [{ fuente, texto }] }`.
2. Crea `src/documentos/documentos.mcp.ts`: la misma definición, `readOnlyHint: true`, y una respuesta de texto con `## Título` por fragmento, o "No encontré nada sobre eso en las políticas de la tienda.".
3. `documentos.module.ts`: agrega `DocumentosMcp` a `controllers` y `DocumentosHerramientas` a `providers`; exporta `DocumentosService` y `DocumentosHerramientas`.
4. `asistente.module.ts` importa `DocumentosModule`. En `asistente.controller.ts`:
   - Inyecta `DocumentosHerramientas`.
   - En `/asistente/chat`, junta las dos fuentes: `{ ...this.herramientas.paraAiSdk({ puedeEscribir: equipo }), ...this.herramientasDocumentos.paraAiSdk() }`.
   - Agrega el párrafo nuevo a `INSTRUCCIONES_CHAT`: para despacho, cambios, devoluciones, cuidado, tallas o pagos, usar `buscar_politicas`, responder solo con lo que digan los fragmentos, citar la fuente, y si no está, decirlo y sugerir escribir a la tienda.
5. `npm run start:dev` y la pregunta:
   ```bash
   curl -s -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Puedo cambiar la talla si lo compré en oferta?"}'
   ```
   La `respuesta` dice algo como "según la política de Cambios y devoluciones…", y en `pasos` aparece `buscar_politicas` con `ok: true`.
6. Algo que no está en las políticas: `"¿Hacen envíos a Argentina?"`. Según cómo reformule el modelo, la herramienta devuelve `encontrado: false` (con el mock, si la pregunta no trae "despacho") o fragmentos que no hablan de Argentina, como "Costo del despacho". En los dos casos el asistente debe decir que no tiene esa información y sugerir escribir a la tienda. Si inventa, es la instrucción la que hay que ajustar.
7. La reformulación: `"¿Cuánto demora un pedido a Punta Arenas?"`. Mira `pasos[0].entrada.pregunta`: ahí está lo que el modelo le mandó a la herramienta. Si lo reformula como "plazo de despacho a zonas extremas", hasta el mock encuentra "Plazos de entrega". El modelo no siempre reformula igual; si no sale a la primera, repite la pregunta.
8. MCP Inspector: transporte Streamable HTTP, URL `http://localhost:3000/mcp`. En la lista aparece `buscar_politicas` junto a las tres de productos. Llámala con `plazo de despacho a zonas extremas`: el primer bloque empieza con `## Despacho` y "Despacho — Plazos de entrega".

## Decir sí o sí
- RAG es tool calling con una herramienta de búsqueda: no hay magia nueva. El modelo decide cuándo buscar y tu código decide dónde.
- Cuando la búsqueda no encuentra nada, la herramienta lo dice explícitamente (`encontrado: false`), y el modelo debe responder que no sabe en vez de inventar.
- Cada fragmento llega con su `fuente`: así el modelo puede citar, y el cliente puede verificar.
- El parámetro `pregunta` dice "reformulada si hace falta": el modelo puede convertir "Punta Arenas" en "zonas extremas" y compensar parte de lo que el buscador no entiende.
- Igual que en el módulo 4, la definición se escribe una vez y la usan el asistente y MCP.

## Cierre
- `npm run build` sin errores y la respuesta del paso 5 trae `buscar_politicas` en `pasos`.
- "Funciona a mano. Falta que los tests lo comprueben contra una base real, sin gastar tokens: eso es la última lección del módulo."
