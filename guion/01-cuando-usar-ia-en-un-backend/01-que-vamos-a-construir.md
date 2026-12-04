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

## A fondo

### El stack, pieza por pieza

El `package.json` de `modulo-01` ya trae casi todo lo que usa el curso, aunque la mayoría se estrena más adelante:

- **NestJS 12** (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`): el framework. Organiza la app en módulos, controladores y services, y conecta todo con inyección de dependencias.
- **`@nestjs/config`**: lee el `.env` y lo valida al arrancar (lección 1.5).
- **`@nestjs/microservices`**: Nest lo usa para "transportes" que no son HTTP clásico. `@rekog/mcp-nest` se monta sobre él (lección 1.4).
- **`@rekog/mcp-nest` 2.1** y **`@modelcontextprotocol/server` 2.4**: la librería que convierte métodos de Nest en tools MCP, y el SDK oficial de MCP que hace el trabajo de protocolo por debajo.
- **Vercel AI SDK 7** (`ai`) y sus proveedores (`@ai-sdk/anthropic`, `@ai-sdk/openai`, `@ai-sdk/google`): una sola API (`generateText`, `streamText`, `embed`) para hablar con cualquier modelo. Se usa desde el módulo 2.
- **zod 4**: schemas que validan datos en tiempo de ejecución y generan tipos de TypeScript. Valida la configuración, los parámetros de las tools y, más adelante, la salida del modelo.

Lo que llega después: TypeORM con Postgres y pgvector (5a y 5b), BullMQ sobre Redis (6) y vitest para los tests (desde el 2).

### Dos caminos a los mismos datos

La demo muestra dos flujos que se parecen, pero el modelo vive en lugares distintos.

**El asistente propio** (`POST /asistente/chat`):

1. Tu servidor recibe la pregunta.
2. Tu servidor llama al modelo con tu API key y le pasa la lista de herramientas.
3. El modelo responde "quiero llamar a tal herramienta con estos argumentos".
4. Tu servidor ejecuta la herramienta, que llama a `ProductosService`, y le devuelve el resultado al modelo.
5. Se repite hasta que el modelo redacta la respuesta final. Los `pasos` de la respuesta son ese registro.

**Claude Code vía MCP**:

1. El modelo de Claude Code decide que necesita `productos_stock_bajo`.
2. Claude Code manda un `tools/call` por HTTP a `http://localhost:3000/mcp`.
3. Tu servidor ejecuta el método y devuelve el resultado. Nunca llama a un modelo.

La diferencia práctica: en el primer camino pagas tú los tokens y controlas el prompt. En el segundo los paga quien usa Claude, y tú solo controlas qué herramientas expones y qué validan.

### Ramas y worktrees

`git worktree add ../tienda-final modulo-09` crea una segunda carpeta de trabajo que comparte el mismo `.git`. Cada carpeta tiene su propio checkout, su `node_modules` y su `.env`, porque son archivos no versionados. Así la demo del proyecto terminado no ensucia la carpeta del curso.

Git no deja tener la misma rama abierta en dos worktrees a la vez. Si `modulo-09` ya está en tu carpeta principal, el comando falla: cambia de rama ahí antes de crearlo.

### El modelo `mock`

Desde el módulo 2, `AI_PROVIDER=mock` usa `MockLanguageModelV4` de `ai/test`: un modelo falso que implementa la misma interfaz que los reales y responde un eco de la pregunta. Sirve para dos cosas: seguir el curso sin API key y tener tests que no gastan tokens ni dependen de la red.

### Errores típicos

- **La demo responde un eco sin sentido**: el `.env` de la carpeta de la demo quedó con `AI_PROVIDER=mock`. Revisa la línea `IA:` que imprime el arranque.
- **`listen EADDRINUSE: address already in use :::3000`**: otro proceso ocupa el puerto (por ejemplo, la carpeta del curso corriendo a la vez). Detén uno de los dos o cambia `PORT`.
- **Claude Code no ve la tool**: el servidor no estaba arriba cuando Claude Code intentó conectarse, o la URL no termina en `/mcp`. Revisa el estado de la conexión con `claude mcp list`.

### Para leer más

- https://modelcontextprotocol.io/specification/2025-11-25/architecture/index
- https://ai-sdk.dev/docs/foundations/overview
