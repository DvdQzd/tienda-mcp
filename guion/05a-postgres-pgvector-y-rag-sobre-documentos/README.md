# Módulo 5a · Postgres, pgvector y RAG sobre documentos

Al terminar, los productos viven en Postgres con TypeORM y migraciones, el stock se ajusta sin carreras, y el asistente responde preguntas sobre las políticas de la tienda citando el documento. Código final: rama `modulo-05a` (punto de partida: `modulo-04`), con 41 tests pasando contra Postgres real. Duración total: unos 90 minutos.

Las primeras tres lecciones mueven el catálogo a Postgres; las seis siguientes arman el RAG sobre las políticas de `docs/politicas/`.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [5a.1 Postgres con Docker y TypeORM](01-postgres-con-docker-y-typeorm.md) | 12 min | Levantar la base y definir el esquema con migraciones |
| [5a.2 Los productos pasan a la base](02-los-productos-pasan-a-la-base.md) | 12 min | Cambiar el service a TypeORM sin tocar el controlador REST ni las tools |
| [5a.3 Ajustes de stock sin carreras](03-ajustes-de-stock-sin-carreras.md) | 8 min | Un UPDATE atómico y un CHECK en la tabla |
| [5a.4 Qué es un embedding](04-que-es-un-embedding.md) | 8 min | Entender vectores, distancia coseno y por qué es otro proveedor |
| [5a.5 Fragmentar documentos](05-fragmentar-documentos.md) | 8 min | Cortar por secciones y darle contexto a cada pedazo |
| [5a.6 Indexar](06-indexar.md) | 12 min | Vectorizar y guardar en una transacción, con índice HNSW |
| [5a.7 Buscar por similitud](07-buscar-por-similitud.md) | 10 min | Consultar con `<=>` y descartar lo irrelevante |
| [5a.8 RAG en el asistente](08-rag-en-el-asistente.md) | 10 min | La herramienta `buscar_politicas` y las respuestas que citan su fuente |
| [5a.9 Tests con Postgres real](09-tests-con-postgres-real.md) | 10 min | Una base de tests que parte siempre igual |

## RAG: indexar y buscar

Son dos caminos que se tocan solo en la tabla `fragmentos`. Indexar pasa pocas veces (al arrancar sin documentos o con `POST /documentos/indexar`); buscar pasa en cada pregunta. Los dos tienen que usar **el mismo modelo de embeddings**.

```mermaid
flowchart LR
  subgraph indexar["Indexar · al arrancar sin documentos o con POST /documentos/indexar"]
    direction TB
    MD["docs/politicas/*.md"] --> FR["fragmentar()<br/>una sección = un fragmento<br/>'Título — Sección'"]
    FR --> EM["EmbeddingsService.vectorizar()<br/>embedMany · 768 dimensiones"]
  end
  DB[("Postgres + pgvector<br/>documentos · fragmentos<br/>embedding vector 768 · índice HNSW")]
  EM -->|"transacción: borra e inserta"| DB
  subgraph buscar["Buscar · en cada pregunta"]
    direction TB
    P["Pregunta del cliente"] --> LLM["Modelo de chat"]
    LLM -->|"tool call buscar_politicas"| BU["DocumentosService.buscar()<br/>vectorizarUno · embed"]
    BU -->|"fragmentos + fuente"| LLM
    LLM --> R["Respuesta que cita la política"]
  end
  BU -->|"ORDER BY distancia coseno LIMIT 4<br/>descarta distancia mayor a 0,8"| DB
```

## Archivos nuevos del módulo

- `docker-compose.yml`, `docker/init-db.sql`: Postgres 16 con pgvector, bases `tienda` y `tienda_test`.
- `src/database/`: `opciones.ts`, `database.module.ts`, `data-source.ts` y las migraciones `1764540000000-productos.ts` y `1764540000001-documentos.ts`.
- `src/productos/`: `producto.entity.ts`, `datos-iniciales.ts`, `productos.seed.ts`.
- `src/llm/`: `embeddings.service.ts`, `embeddings-mock.ts`.
- `src/documentos/`: `fragmentar.ts`, entidades, service, controlador, seed, herramienta y MCP.
- `src/common/common.module.ts`: `AccesoService` pasa a ser global.
- `docs/politicas/`: cinco políticas ficticias de la tienda.
- `test/setup.ts`, `test/helpers.ts`, `test/documentos.spec.ts`.
