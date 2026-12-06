# Módulo 5a · Postgres, pgvector y RAG sobre documentos

Al terminar, los productos viven en Postgres con TypeORM y migraciones, el stock se ajusta sin carreras, y el asistente responde preguntas sobre las políticas de la tienda citando el documento. Código final: rama `modulo-05a` (punto de partida: `modulo-04`), con 49 tests pasando contra Postgres real. Duración total: unos 90 minutos.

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

## Conceptos del módulo

Prerrequisitos: el módulo 4 (tool calling con el AI SDK y el servidor MCP), SQL básico (`SELECT`, `UPDATE`, `JOIN`, claves foráneas) y haber usado Docker Compose alguna vez.

- **Postgres con pgvector en Docker (5a.1):** la imagen `pgvector/pgvector:pg16` trae la extensión; el volumen `datos` guarda la base y `init-db.sql` crea `tienda_test` solo la primera vez.
- **Migraciones en vez de `synchronize` (5a.1, 5a.6):** el esquema es SQL explícito y versionado en la tabla `migrations`; la app aplica las pendientes al arrancar y la CLI revierte desde `dist/`.
- **Entidades y repositorios de TypeORM (5a.2):** la entidad mapea propiedades a columnas (`precioClp` a `precio_clp`); `forFeature` e `@InjectRepository` entregan el repositorio al service.
- **Consultas parametrizadas (5a.2, 5a.7):** el texto del usuario y los vectores viajan como `$1`, `$2`, nunca pegados en el SQL.
- **Seeds en `onApplicationBootstrap` (5a.2, 5a.6):** cargan el catálogo y las políticas solo si las tablas están vacías.
- **UPDATE condicional atómico (5a.3, 5a.9):** la suma y la validación van en la misma sentencia; Read Committed reevalúa el `WHERE` y el `CHECK (stock >= 0)` es la última red.
- **Embedding y distancia coseno (5a.4, 5a.7):** un texto se vuelve un vector de 768 números; la distancia coseno (`<=>`) va de 0 (misma dirección) a 2 (opuestos) y no depende del largo.
- **`EmbeddingsService` y su proveedor (5a.4):** `embed` y `embedMany` con `dimensions: 768`, detrás del token `EMBEDDING_MODEL`, independiente del modelo de chat.
- **Fragmentación con encabezado (5a.5):** una sección `##` es un fragmento que empieza con "Título — Sección"; el tamaño se elige midiendo con preguntas reales.
- **Indexar en una transacción (5a.6):** los embeddings se piden afuera; dentro, `upsert` del documento y reemplazo de sus fragmentos, todo o nada.
- **Índice HNSW (5a.6, 5a.7):** grafo en capas para búsqueda aproximada; `m` y `ef_construction` al construir, `hnsw.ef_search` al consultar.
- **Umbral de distancia (5a.7):** descarta fragmentos lejanos; depende del modelo de embeddings y hay que calibrarlo.
- **RAG como herramienta (5a.8):** `buscar_politicas` entrega fragmentos con su `fuente`; el modelo decide cuándo buscar, reformula y cita. Sus límites: si la búsqueda falla, el modelo no sabe.
- **Tests con base real y modelos falsos (5a.9):** `setup.ts`, `crearApp` con `TRUNCATE` y resiembra, `fileParallelism: false` y mocks deterministas.
