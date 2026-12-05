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

## A fondo

### Qué es RAG
RAG significa Retrieval-Augmented Generation: generación aumentada con recuperación. El nombre viene de un paper de 2020 (Lewis y otros). La idea es simple: antes de que el modelo responda, buscas textos relevantes y se los pones en el contexto. El modelo responde a partir de esos textos y no solo de lo que aprendió en su entrenamiento.

Resuelve dos problemas. El modelo no conoce las políticas de esta tienda, porque son privadas y ficticias. Y aunque las conociera, cambian: un documento re-indexado se actualiza en minutos; un modelo, nunca.

Hay dos formas comunes de armarlo:
- **Buscar siempre:** cada pregunta se vectoriza, se buscan fragmentos y se pegan en el prompt antes de llamar al modelo. Es una sola llamada al modelo y es predecible. Pero busca también para "hola" o para "¿tienen polerones grises?", y gasta un embedding y tokens de contexto en cada mensaje.
- **Buscar como herramienta:** el modelo decide si buscar y con qué texto. Es lo que hace este módulo. Cuesta una vuelta más al modelo, pero solo busca cuando hace falta y puede reformular la pregunta.

### Qué viaja en una pregunta, paso a paso
Con "¿Puedo cambiar la talla si lo compré en oferta?" en `/asistente/chat`:

1. `generateText` hace la primera llamada al proveedor de chat. Manda las instrucciones (`INSTRUCCIONES_CHAT`), el mensaje del usuario y la lista de herramientas. Cada herramienta va con su nombre, su `description` y un JSON Schema generado desde el schema de Zod. Las `.describe()` de Zod pasan a ser `description` dentro del JSON Schema: así llega "reformulada si hace falta".
2. El modelo responde con una llamada a herramienta, por ejemplo `buscar_politicas` con `{ "pregunta": "cambiar talla de producto en oferta" }`, y `finishReason` en `tool-calls`.
3. El AI SDK valida esa entrada con el schema (`min(3)`) y ejecuta `execute`. Eso hace una llamada al proveedor de embeddings (`vectorizarUno`) y una consulta SQL.
4. El objeto que devuelve `execute` se agrega al historial como resultado de herramienta, en formato JSON.
5. Segunda llamada al proveedor de chat, con todo el historial. Como `stopWhen: stepCountIs(5)` todavía lo permite, el modelo puede buscar de nuevo o responder. Normalmente responde con texto y `finishReason` en `stop`.

En total son dos llamadas al modelo de chat y una al de embeddings. El test de `documentos.spec.ts` comprueba el paso 4: revisa que el prompt de la segunda llamada (`doGenerateCalls[1]`) termine con un resultado que contiene `"fuente":"Cambios y devoluciones"`.

### Por qué el resultado tiene esa forma
`execute` devuelve `{ encontrado: true, fragmentos: [{ fuente, texto }] }`. Cada decisión tiene un motivo:
- **`fuente`:** el título del documento, para citar. El texto ya trae la sección en su encabezado.
- **Sin `distancia` ni `slug`:** al modelo no le sirven y gastan tokens. La distancia sí es útil para ti, y por eso `GET /documentos/buscar` la muestra.
- **`encontrado: false` explícito:** un arreglo vacío también dice "no hay nada", pero un campo con nombre es más difícil de malinterpretar. Junto con la instrucción "si no encuentras la respuesta en las políticas, dilo", empuja al modelo a no inventar.

Si `execute` lanza un error (por ejemplo, el proveedor de embeddings rechaza la key), el AI SDK no corta la conversación. Lo convierte en un resultado de error para esa herramienta, el modelo lo ve y decide qué responder. En la respuesta de la API lo ves como `ok: false` en `pasos`. Por eso, en el chat, un error de embeddings no llega como 502: llega como una respuesta del modelo que dice que no pudo consultar.

### La reformulación
El parámetro `pregunta` lo escribe el modelo, no el cliente. Un buen modelo transforma "¿Cuánto demora un pedido a Punta Arenas?" en algo como "plazo de despacho a zonas extremas". Con el mock de embeddings eso cambia todo: la pregunta original deja "Plazos de entrega" a 0,903 (fuera del umbral) y la reformulada lo pone primero, a 0,675.

Con un modelo de embeddings real la diferencia es menor, porque entiende sinónimos. Pero igual ayuda: el modelo de chat sabe que Punta Arenas está en Magallanes, y el de embeddings puede no saberlo.

### La misma herramienta en MCP
`DocumentosMcp` usa la misma `DEFINICION_BUSCAR_POLITICAS`. La diferencia es el formato de salida: MCP devuelve bloques de contenido, y aquí es un solo bloque de texto con `## Título` antes de cada fragmento. El cliente MCP (el Inspector, o una app con su propio modelo) recibe ese texto y su modelo decide cómo usarlo. `readOnlyHint: true` le avisa al cliente que la herramienta no cambia nada, así que puede llamarla con menos fricción.

### Los límites de RAG
RAG mejora mucho las respuestas, pero no las garantiza. Los límites que más vas a ver:
- **Si la búsqueda falla, el modelo no sabe.** La calidad del RAG nunca supera la de la búsqueda. Es el caso de Punta Arenas con el mock.
- **Top-k es local.** Sirve para preguntas que responde un pedazo. Falla en preguntas que necesitan todo el corpus: "¿qué políticas mencionan plazos?" o "resume todas las políticas". Para eso hay que recorrer los documentos, no buscar 4 fragmentos.
- **Los cortes pierden contexto.** Si la respuesta queda repartida entre dos fragmentos y solo llega uno, la respuesta sale incompleta.
- **El índice envejece.** Si editas una política y no re-indexas, el asistente cita la versión vieja con total seguridad.
- **La cita la escribe el modelo.** El código no comprueba que "según la política de Cambios y devoluciones" corresponda a un fragmento que llegó. Si necesitas trazabilidad, devuelve también las fuentes en la respuesta de la API.
- **El modelo puede ignorar los fragmentos** o mezclarlos con lo que "sabe" de otras tiendas, como "normalmente son 30 días". Las instrucciones lo reducen, no lo eliminan.
- **Puede no llamar a la herramienta.** Si `pasos` viene vacío, el modelo respondió de memoria. Se corrige con una descripción y unas instrucciones más claras.
- **Los documentos también son entrada para el modelo.** Aquí los escribe la tienda. Si algún día indexas texto de terceros (reseñas, correos), ese texto puede traer instrucciones escondidas, lo que se llama prompt injection. Trátalo como entrada no confiable.

### Errores típicos
- `pasos` vacío y una respuesta genérica: el modelo no usó la herramienta. Revisa la descripción y las instrucciones.
- `buscar_politicas` con `ok: false`: falló `execute`. Mira el log: suele ser el proveedor de embeddings o la base.
- Con `AI_PROVIDER=mock`, el paso es siempre `buscar_productos`: el mock llama a la primera herramienta de la lista. Para esta demo necesitas un modelo real.
- Cita una política que no existe: el modelo inventó la fuente. Endurece la instrucción y revisa qué fragmentos llegaron.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
- https://ai-sdk.dev/cookbook/guides/rag-chatbot
- https://arxiv.org/abs/2005.11401
