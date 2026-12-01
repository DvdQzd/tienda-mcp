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
- **La rama `inicio`** queda como el punto de partida del video gratuito de MCP. El servidor MCP de la rama `modulo-01` se presenta en el módulo 1 como adelanto, y en el módulo 7 se completa con auth y deploy.
- **Proveedor de IA:** Vercel AI SDK, para cambiar entre Claude, OpenAI o Gemini con una variable de entorno. También hay un modelo de prueba (`mock`) para que el curso funcione sin API key y para los tests.
- **Formato de cada lección:** 5–12 minutos, una sola idea, y termina con el código compilando. Cada lección tiene un objetivo, lo que se muestra en pantalla y los puntos que tienes que decir sí o sí.

## Arquitectura de referencia

```mermaid
flowchart LR
  app["App web, curl o el equipo de la tienda"]
  cliente["Cliente del asistente"]
  claude["Claude, Claude Code<br/>u otro cliente MCP"]

  subgraph puertas["Tres puertas"]
    rest["REST<br/>*.controller.ts"]
    asistente["Asistente<br/>/asistente/* y /postventa/chat"]
    mcp["MCP · /mcp<br/>*.mcp.ts, OAuth con GitHub"]
  end

  subgraph negocio["Lógica de negocio"]
    productos["ProductosService"]
    documentos["DocumentosService"]
    postventa["PostventaService"]
  end

  subgraph llm["src/llm: la única capa que conoce al proveedor"]
    llmservice["LlmService<br/>generateText y streamText"]
    embeddings["EmbeddingsService<br/>embed y embedMany"]
  end

  proveedor["Proveedor de IA<br/>Anthropic, OpenAI, Google o mock<br/>según AI_PROVIDER"]
  db[("Postgres + pgvector")]
  redis[("Redis + BullMQ")]

  app --> rest
  cliente --> asistente
  claude --> mcp

  rest --> negocio
  asistente -->|"herramientas<br/>*.herramientas.ts"| negocio
  mcp --> negocio

  asistente --> llmservice
  llmservice --> proveedor
  embeddings --> proveedor
  negocio -->|"buscar por significado"| embeddings

  negocio --> db
  negocio -->|"colas"| redis
  llmservice -.->|"trazas"| db
```

REST, el asistente y MCP son tres puertas a los mismos services: ninguna duplica la lógica de negocio. Solo la capa `src/llm/` conoce al proveedor de IA: `LlmModule` crea el modelo según `AI_PROVIDER`, `LlmService` es el único que le pide texto y `EmbeddingsService` el único que le pide vectores. En la puerta MCP el modelo vive en el cliente (Claude), así que esa puerta no pasa por `LlmService`. Es el diagrama de la lección 1.3 y el mapa al que se vuelve en cada módulo.

## Decisiones tomadas

- **El módulo 5 se parte en dos.** 5a «RAG sobre documentos» y 5b «Vectorizar tu base de datos existente», con backfill por lotes y sincronización incremental; el re-embedding se conecta con las colas BullMQ del módulo 6.
- **ORM: TypeORM.** Los productos pasan de memoria a Postgres + pgvector (con docker compose) en la primera lección del 5a, para que 5a y 5b trabajen sobre la misma base. TypeORM ya tiene [columnas de tipo vector para Postgres](https://typeorm.io/docs/drivers/postgres); la sintaxis exacta se confirma al escribir el módulo.
- **Trazas en Postgres, no en OpenTelemetry.** En el módulo 8 las trazas son una tabla y dos endpoints: se entienden en un video y no piden otro servicio. El AI SDK también ofrece opciones de telemetría para enviar los datos a una herramienta externa; se menciona como el siguiente paso cuando el volumen lo justifique.

## Correcciones que están en `main` y no en las ramas de los módulos

La revisión del 1 de diciembre encontró problemas en el código. Se arreglaron en `main`; las ramas `modulo-01` a `modulo-09` siguen como estaban, porque el guion de cada lección describe esa rama (archivos, pasos y cantidad de tests). Al grabar, ten presente estas diferencias:

| Tema | Ramas de los módulos | `main` | Módulo |
| --- | --- | --- | --- |
| Timeouts del proveedor | 500 genérico, o 200 vacío en streaming | 504 con mensaje claro | 2 |
| Salida estructurada con OpenAI | Probablemente falla (modo estricto) | `strictJsonSchema: false` en `extraer()` | 3 |
| Búsqueda por texto | "polerones grises" no encuentra nada | Plurales, femenino y tallas como palabra exacta | 4 |
| `/documentos` | Errores del proveedor como 500; políticas borradas siguen apareciendo | Filtro de errores, `q` validada y con límite por IP; se borran las políticas que ya no existen | 5a |
| Búsqueda por significado | Mezcla vectores de modelos distintos | Solo vectores del modelo actual | 5b |
| Tareas | Ids correlativos; una tarea cortada por un reinicio se repite | Ids uuid; `maxStalledCount: 0` | 6 |
| OAuth | Las credenciales del `.env` no se leen (OAuth queda apagado); sin pantalla de consentimiento | `.env` cargado en `McpModule`; consentimiento activado; `/salud` con timeout; `ajustar_stock` por MCP registra quién lo pidió | 7 |
| Aprobaciones | Una por mensaje; con dos pendientes se puede ajustar dos veces | `aprobaciones: [...]`, todas juntas; 409 si hay pendientes; `ajustar_stock` idempotente por id de llamada (tabla `ajustes_stock`) | 8 |
| Límite por IP | Uno por ruta; `trust proxy` fijo | Un solo contador por IP; `TRUST_PROXY` en el `.env` | 8 |
| Postventa | Rechazo sin nota; fechas de demo que envejecen; evals que dejan solicitudes | Nota obligatoria al rechazar; fechas recalculadas al arrancar; los evals reinician los pedidos de demo | 9 |
| Otros | Node 20 en el README; datos de demo siempre | Node 22.12 o superior (`engines`); `SEMBRAR_DATOS_DEMO` | 1, 5b |

`main` tiene 128 tests (14 más que `modulo-09`).

