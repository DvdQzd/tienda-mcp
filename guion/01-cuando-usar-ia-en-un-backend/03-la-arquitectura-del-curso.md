# 1.3 La arquitectura del curso

> Módulo 1 · Cuándo usar IA en un backend · 8 min · código: rama `modulo-01`

**Objetivo:** entender cómo encajan los services, las tres puertas (REST, asistente y MCP) y la capa de LLM.

## Antes de grabar
- El diagrama de la sección [Arquitectura de referencia](../README.md#arquitectura-de-referencia) preparado **por capas**, para ir mostrándolo de a poco (en Excalidraw o en láminas, una por paso).
- No se toca el código.

## En pantalla
1. **Los services**, al centro: `ProductosService`, `DocumentosService`, `PostventaService`. Aquí vive la lógica de negocio.
2. **Puerta REST**: los controladores de siempre (`GET /productos`). Ya existe en la rama `inicio`.
3. **Puerta MCP**: `/mcp` con los archivos `*.mcp.ts`. Un adelanto ya viene en `modulo-01`; en el módulo 7 le ponemos login con GitHub.
4. **La capa de IA**, `src/llm/`: `LlmService` y, a la derecha, el proveedor (Anthropic, OpenAI, Google o `mock`), elegido con `AI_PROVIDER` en el `.env` (módulo 2).
5. **Puerta del asistente**: `/asistente/*` le pide respuestas a `LlmService` y le pasa herramientas (`*.herramientas.ts`) que llaman a los mismos services (módulo 4).
6. **Lo que llega después**: Postgres + pgvector (módulos 5a y 5b), `EmbeddingsService` para buscar por significado (desde el 5a), Redis + BullMQ para las colas (módulo 6) y las trazas de cada llamada al modelo (módulo 8).
7. Volver al diagrama completo y marcar con el dedo las tres flechas que llegan a los services.

## Decir sí o sí
- La lógica de negocio vive en los services y nadie la duplica. REST, el asistente y MCP son **tres puertas a los mismos services**.
- Solo la capa `src/llm/` conoce al proveedor: `LlmService` le habla para generar texto (y `EmbeddingsService` para los vectores). El resto de la app no sabe si atrás hay Claude, OpenAI, Gemini o el `mock`.
- En la puerta MCP el modelo está **en el cliente** (Claude, por ejemplo): nuestro servidor solo expone herramientas y no llama a ningún modelo.
- Este diagrama es el mapa del curso: cada módulo agrega una pieza y volvemos a él al empezar.

## Cierre
- Sin código.
- Puente: «Ahora abramos el proyecto y veamos qué piezas de este diagrama ya existen».
