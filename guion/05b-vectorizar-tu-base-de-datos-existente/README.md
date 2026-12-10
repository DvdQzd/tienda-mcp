# Módulo 5b · Vectorizar tu base de datos existente

Al terminar, los 59 productos del catálogo tienen embedding, se vectorizan por lotes sin detener la tienda, se mantienen al día cuando alguien los edita, y el asistente recomienda por necesidad ("un regalo para alguien que ama la montaña") con filtros exactos de talla, precio y stock. Código final: rama `modulo-05b`, con 61 tests pasando (49 del 5a + 12 nuevos en `test/vectorizacion.spec.ts`). Punto de partida: rama `modulo-05a`. Duración total: unos 80 minutos.

En este módulo todavía no hay Redis ni BullMQ: la sincronización usa eventos de Nest (`@nestjs/event-emitter`) en el mismo proceso. En el módulo 6 pasa a una cola.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [5b.1 Una base que ya existe](01-una-base-que-ya-existe.md) | 8 min | Cargar el catálogo ampliado y ver por qué la búsqueda por palabras no alcanza |
| [5b.2 Qué vectorizar y qué no](02-que-vectorizar-y-que-no.md) | 6 min | Elegir el texto que describe al producto |
| [5b.3 La migración](03-la-migracion.md) | 8 min | Agregar columnas sin romper lo que ya funciona |
| [5b.4 Backfill por lotes](04-backfill-por-lotes.md) | 12 min | Vectorizar todo lo pendiente, de forma reanudable |
| [5b.5 Mantenerlo al día](05-mantenerlo-al-dia.md) | 12 min | Re-vectorizar solo cuando cambia el texto |
| [5b.6 Cambiar de modelo](06-cambiar-de-modelo.md) | 10 min | Saber con qué modelo se generó cada vector y re-vectorizar con un script |
| [5b.7 Búsqueda híbrida](07-busqueda-hibrida.md) | 10 min | SQL para lo exacto, pgvector para el significado |
| [5b.8 Recomendar en el asistente](08-recomendar-en-el-asistente.md) | 8 min | La herramienta `recomendar_productos` en el asistente y en MCP |
| [5b.9 Tests de vectorización](09-tests-de-vectorizacion.md) | 8 min | Contar llamadas, simular caídas y esperar eventos |

## Diagrama

Backfill (todo lo pendiente, por lotes) y sincronización incremental (un producto cuando cambia su texto). Las dos escriben en las mismas columnas; la búsqueda solo lee.

```mermaid
flowchart LR
  subgraph Backfill["Backfill (5b.4 y 5b.6)"]
    A["Al arrancar<br/>VECTORIZAR_AL_ARRANCAR=true"] --> B
    S["npm run vectorizar -- 100"] --> B
    B["backfill()<br/>pendientes: embedding NULL<br/>o embedding_modelo distinto<br/>sku #gt; último, LIMIT lote"]
  end
  subgraph Sync["Sincronización (5b.5)"]
    P["POST /productos<br/>PATCH /productos/:sku<br/>(x-staff-key)"] --> T{"¿cambió el texto?"}
    T -- "no (precio)" --> X["nada que pagar"]
    T -- sí --> N["UPDATE: embedding = NULL"] --> E(["evento producto.texto-cambiado"]) --> L["@OnEvent → sincronizar(sku)"]
  end
  B --> V["vectorizarYGuardar()<br/>1 llamada al proveedor por lote<br/>(fuera de la transacción)"]
  L --> V
  V --> DB[("productos<br/>embedding · embedding_hash · embedding_modelo")]
  DB --> Q["buscar(): WHERE talla/precio/stock<br/>ORDER BY embedding #lt;=#gt; vector"] --> R["recomendar_productos<br/>(asistente y MCP)"]
```

## Archivos que toca el módulo

- Nuevos: `src/productos/productos-vectorizacion.service.ts`, `src/database/migrations/1764540000002-embeddings-productos.ts`, `src/scripts/vectorizar-productos.ts`, `src/scripts/sin-vectorizar-al-arrancar.ts`, `test/vectorizacion.spec.ts`.
- Cambian: `datos-iniciales.ts`, `productos.seed.ts`, `producto.entity.ts`, `productos.service.ts`, `productos.controller.ts`, `productos.herramientas.ts`, `productos.mcp.ts`, `productos.module.ts`, `app.module.ts`, `config/env.ts`, `.env.example`, `package.json`, `database/opciones.ts`, `llm/embeddings.service.ts`, `llm/embeddings-mock.ts`, `documentos/documento.entity.ts`, `documentos.service.ts`, `documentos.seed.ts` y, en `test/`, `buscar.spec.ts`, `herramientas.spec.ts`, `helpers.ts` y `setup.ts`.

## Conceptos del módulo

Prerrequisitos: el módulo 5a (embeddings, `vector(768)`, `<=>` e índice HNSW), migraciones de TypeORM, providers y ciclo de vida de Nest, y SQL básico (`WHERE`, `ORDER BY`, `LIMIT`, transacciones).

- **Seed sin pisar datos (5b.1):** `orIgnore()` genera `ON CONFLICT DO NOTHING`; `updateEntity(false)` evita que TypeORM copie el `RETURNING` en los objetos por posición y los deje corridos.
- **Texto para embedding (5b.2):** nombre, categoría, color y descripción. Precio, stock y talla quedan fuera: cambian seguido, no tienen significado y se filtran mejor con SQL.
- **Hash del texto (5b.2, 5b.5, 5b.9):** SHA-256 de modelo + texto, 64 caracteres. Registra de qué texto salió cada vector; sirve para detectar deriva y para los tests. La decisión de re-vectorizar al editar compara los textos directamente.
- **Migración aditiva (5b.3):** columnas nuevas en NULL, sin reescribir la tabla, pero con un lock `ACCESS EXCLUSIVE` breve. `CREATE INDEX CONCURRENTLY` no corre dentro de una transacción.
- **`select: false` (5b.3):** el vector no viaja en cada consulta; no aplica a un `RETURNING *` escrito a mano.
- **Backfill por lotes (5b.4, 5b.6):** "pendiente" definido en SQL, paginación por llave (`sku > último`, nunca OFFSET), proveedor fuera de la transacción y una transacción por lote. Idempotente y reanudable.
- **Tareas en segundo plano al arrancar (5b.4):** `void promesa.catch(...)` en `onApplicationBootstrap` para no retrasar la API ni tumbarla si falla.
- **Sincronización por eventos (5b.5):** el `UPDATE` que cambia el texto pone el vector en NULL; `@OnEvent(..., { async: true })` lo recalcula después. La fila pendiente es lo durable; el evento es solo un aviso.
- **Síncrono vs eventos vs colas (5b.5, módulo 6):** latencia y acoplamiento con el proveedor, contra eventos que se pierden al reiniciar, contra una cola con reintentos que exige Redis e idempotencia.
- **Modelo de embeddings por vector (5b.6):** `embedding_modelo` con `proveedor/modelo`; `IS DISTINCT FROM` deja pendiente todo lo de otro modelo, incluidos los NULL.
- **Script con Nest sin HTTP (5b.6):** `createApplicationContext`, apagar el backfill del arranque antes de cargar `AppModule` y `app.close()` al final.
- **Búsqueda híbrida (5b.7):** filtros exactos en el `WHERE`, orden por `<=>`, agrupado por línea y `DISTANCIA_MAXIMA`.
- **Índice HNSW con filtros (5b.7):** el índice filtra después de buscar (`hnsw.ef_search` = 40 por defecto) y puede devolver menos resultados; escaneos iterativos desde pgvector 0.8.0 e índices parciales.
- **Herramienta compartida (5b.8):** `recomendar_productos` definida una vez para el AI SDK y para MCP; el modelo separa la necesidad (vector) de los filtros (SQL).
- **Tests de costo (5b.9):** espía de embeddings que cuenta y falla a pedido, base real y `vi.waitFor` para lo asíncrono.
