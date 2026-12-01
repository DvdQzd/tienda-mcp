# Módulo 5b · Vectorizar tu base de datos existente

Al terminar, los 59 productos del catálogo tienen embedding, se vectorizan por lotes sin detener la tienda, se mantienen al día cuando alguien los edita, y el asistente recomienda por necesidad ("un regalo para alguien que ama la montaña") con filtros exactos de talla, precio y stock. Código final: rama `modulo-05b`, con 50 tests pasando (38 del 5a + 12 nuevos en `test/vectorizacion.spec.ts`). Punto de partida: rama `modulo-05a`. Duración total: unos 80 minutos.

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
