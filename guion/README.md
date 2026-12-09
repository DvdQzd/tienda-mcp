# Guion del curso: NestJS + IA y agentes

Un archivo por lección, una carpeta por módulo. Cada lección tiene lo que se muestra en pantalla y lo que hay que decir sí o sí; el `README.md` de cada módulo tiene el objetivo, la tabla de lecciones y los diagramas.

## Módulos

| Módulo | Lecciones | Código |
| --- | --- | --- |
| [Video gratis · Tu API NestJS como servidor MCP](00-video-gratis-mcp/README.md) | 4 partes | `inicio` → `video-mcp` |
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
- **La rama `inicio`** queda como el punto de partida del video gratuito de MCP, y **la rama `video-mcp`** es cómo queda el código al terminar ese video. El servidor MCP de la rama `modulo-01` se presenta en el módulo 1 como adelanto, y en el módulo 7 se completa con auth y deploy.
- **Proveedor de IA:** Vercel AI SDK, para cambiar entre Claude, OpenAI o Gemini con una variable de entorno. También hay un modelo de prueba (`mock`) para que el curso funcione sin API key y para los tests.
- **Formato de cada lección:** 5–14 minutos, una sola idea, y termina con el código compilando. Cada lección tiene un objetivo, lo que se muestra en pantalla y los puntos que tienes que decir sí o sí.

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
- **ORM: TypeORM.** Los productos pasan de memoria a Postgres + pgvector (con docker compose) en la primera lección del 5a, para que 5a y 5b trabajen sobre la misma base. TypeORM ya tiene [columnas de tipo vector para Postgres](https://typeorm.io/docs/drivers/postgres): `@Column('vector', { length: 768 })`. El esquema lo definen migraciones con SQL explícito, nunca `synchronize`.
- **Trazas en Postgres, no en OpenTelemetry.** En el módulo 8 las trazas son una tabla y dos endpoints: se entienden en un video y no piden otro servicio. El AI SDK también ofrece opciones de telemetría para enviar los datos a una herramienta externa; se menciona como el siguiente paso cuando el volumen lo justifique.

## Revisión del 1 de diciembre

La revisión por módulo encontró problemas en el código (timeouts, búsqueda en plural, OAuth que no leía el `.env`, aprobaciones repetibles, entre otros). Los arreglos están en cada rama: `modulo-0N` tiene los de su módulo y los de los anteriores, y `main` tiene el mismo código que `modulo-09`. El guion de cada lección ya los incluye, con la cantidad de tests de cada rama: 20, 30, 42, 49, 61, 74, 83, 121 y 144 del módulo 2 al 9. Después de la revisión, el módulo 9 sumó la bandeja de avisos pendientes (lección 9.7), para que un aviso no se pierda si Redis falla. Una segunda revisión, módulo por módulo contra el proyecto terminado, corrigió comentarios y READMEs de las ramas, que OAuth solo se monte con las credenciales completas (módulo 7), y el guion donde no coincidía con el código.

## Arreglos del 6 de diciembre

Una tercera ronda arregló ocho problemas de código, cada uno desde la primera rama donde aparecía y propagado hasta `main`: `?umbral=` vacío (y `?dias=`/`?limite=`) usan su valor por defecto (2.4, 8.3); los errores 429 y 504 del proveedor llegan con su código también en streaming (2.6); APIs deprecadas del AI SDK reemplazadas por `isStepCount` y `usage` (4.3); "polera" ya no trae polerones (4.4, 5a.2); la contraseña de `REDIS_URL` se decodifica, encolar con Redis caído responde 503 en vez de colgarse, y Ctrl+C cierra los workers en orden (6.2); y `ajustar_stock` por MCP acepta una clave de idempotencia (8.8). El guion suma las limitaciones de la librería de OAuth (README del módulo 7), las capas de defensa del proyecto (README del módulo 8) y el gasto que no se registra (9.10). Los tests por rama quedaron en 20, 30, 42, 49, 61, 74, 83, 121 y 144 del módulo 2 al 9.
