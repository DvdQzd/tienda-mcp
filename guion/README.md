# Guion del curso: NestJS + IA y agentes

Un archivo por lección, una carpeta por módulo. Cada lección tiene lo que se muestra en pantalla y lo que hay que decir sí o sí; el `README.md` de cada módulo tiene el objetivo, la tabla de lecciones y los diagramas.

## Módulos

| Módulo | Lecciones | Código |
| --- | --- | --- |
| [1 · Cuándo usar IA en un backend](01-cuando-usar-ia-en-un-backend/README.md) | 5 | `modulo-01` |
| [2 · Una capa de LLM inyectable](02-una-capa-de-llm-inyectable/README.md) | 8 | `modulo-02` |
| [3 · Salida estructurada](03-salida-estructurada/README.md) | 6 | `modulo-03` |
| [4 · Tool calling](04-tool-calling/README.md) | 8 | `modulo-04` |
| [5a · Postgres, pgvector y RAG sobre documentos](05a-postgres-pgvector-y-rag-sobre-documentos/README.md) | 9 | `modulo-05a` |
| [5b · Vectorizar tu base de datos existente](05b-vectorizar-tu-base-de-datos-existente/README.md) | 9 | `modulo-05b` |
| [6 · Agentes en producción](06-agentes-en-produccion/README.md) | 9 | `modulo-06` |
| [7 · MCP en producción](07-mcp-en-produccion/README.md) | 9 | `modulo-07` |
| [8 · Observabilidad, evals y seguridad](08-observabilidad-evals-y-seguridad/README.md) | 10 | `modulo-08` |
| [9 · Proyecto final: agente de postventa](09-proyecto-final-agente-de-postventa/README.md) | 10 | `modulo-09` |

## Cómo está armado

Todo el curso construye un solo proyecto: el asistente de la tienda en el repo privado [DvdQzd/tienda-mcp](https://github.com/DvdQzd/tienda-mcp), que crece módulo a módulo.

- **Una rama por módulo:** `modulo-01`, `modulo-02`, etc. Marcan cómo queda el código al terminar cada módulo. El alumno que se pierde hace checkout de la rama anterior y sigue desde ahí.
- **La rama `inicio`** queda como el punto de partida del video gratuito de MCP. El servidor MCP que ya está en `main` se presenta en el módulo 1 como adelanto, y en el módulo 7 se completa con auth y deploy.
- **Proveedor de IA:** Vercel AI SDK, para cambiar entre Claude, OpenAI o Gemini con una variable de entorno. También hay un modelo de prueba (`mock`) para que el curso funcione sin API key y para los tests.
- **Formato de cada lección:** 5–12 minutos, una sola idea, y termina con el código compilando. Cada lección tiene un objetivo, lo que se muestra en pantalla y los puntos que tienes que decir sí o sí.

## Arquitectura de referencia

> **Diagrama:** arquitectura de referencia del curso. _(Pendiente: versión en Mermaid.)_

REST, el asistente y MCP son tres puertas a los mismos services, y solo `LlmService` conoce al proveedor de IA. Es el diagrama de la lección 1.3 y el mapa al que se vuelve en cada módulo.

## Decisiones tomadas

- **El módulo 5 se parte en dos.** 5a «RAG sobre documentos» y 5b «Vectorizar tu base de datos existente», con backfill por lotes y sincronización incremental; el re-embedding se conecta con las colas BullMQ del módulo 6.
- **ORM: TypeORM.** Los productos pasan de memoria a Postgres + pgvector (con docker compose) en la primera lección del 5a, para que 5a y 5b trabajen sobre la misma base. TypeORM ya tiene [columnas de tipo vector para Postgres](https://typeorm.io/docs/drivers/postgres); la sintaxis exacta se confirma al escribir el módulo.
- **Trazas en Postgres, no en OpenTelemetry.** En el módulo 8 las trazas son una tabla y dos endpoints: se entienden en un video y no piden otro servicio. El AI SDK también ofrece opciones de telemetría para enviar los datos a una herramienta externa; se menciona como el siguiente paso cuando el volumen lo justifique.
