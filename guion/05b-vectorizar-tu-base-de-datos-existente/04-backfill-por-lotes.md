# 5b.4 Backfill por lotes

> Módulo 5b · Vectorizar tu base de datos existente · 12 min · código: rama `modulo-05b`

**Objetivo:** vectorizar todos los productos pendientes por lotes, de forma reanudable, sin bloquear el arranque de la API.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.3 (columnas creadas, todas en NULL).
- `docker compose up -d`. `.env` con `EMBEDDINGS_PROVIDER=mock`.
- Abiertos: `src/llm/embeddings.service.ts`, `src/productos/productos-vectorizacion.service.ts`, `src/productos/productos.module.ts`, `src/productos/productos.controller.ts`, `src/productos/productos.seed.ts`, `src/config/env.ts`.
- Sugerencia: la clase `ProductosVectorizacion` es larga; escribe en vivo `pendientes()` y `backfill()` y pega el resto.

## En pantalla
1. `EmbeddingsService`: agregar el getter `idModelo` (`"proveedor/modelo"`; con el mock da `mock/bolsa-de-palabras`). Lo usamos a fondo en la 5b.6.
2. En `productos-vectorizacion.service.ts`, la clase `ProductosVectorizacion` (`@Injectable`, con el repositorio de `Producto` y `EmbeddingsService`):
   - `get modelo()` → `this.embeddings.idModelo`.
   - `pendientes()`: el query builder con la definición de "pendiente":
     ```ts
     .where('(p.embedding IS NULL OR p.embedding_modelo IS DISTINCT FROM :modelo)', { modelo: this.modelo })
     ```
   - `estado()` → `{ modelo, total, vectorizados, pendientes }`.
   - `backfill({ tamanoLote = 50 })`:
     ```ts
     const lote = await this.pendientes()
       .andWhere('p.sku > :ultimoSku', { ultimoSku })
       .orderBy('p.sku')
       .limit(tamanoLote)
       .getMany();
     if (lote.length === 0) break;
     await this.vectorizarYGuardar(lote);
     ultimoSku = lote.at(-1)!.sku;
     ```
   - `vectorizarYGuardar()`: primero `this.embeddings.vectorizar(textos)` (una llamada al proveedor por lote, **fuera** de la transacción) y después, dentro de `this.repo.manager.transaction(...)`, un `tx.update()` por producto con `embedding`, `embeddingHash: hashTexto(texto, this.modelo)` y `embeddingModelo`.
3. `productos.module.ts`: agregar `ProductosVectorizacion` a `providers` y `exports`.
4. `productos.controller.ts`: inyectar `ProductosVectorizacion` y agregar `GET /productos/vectorizacion` → `this.vectorizacion.estado()`. Ponerlo **antes** de `@Get(':sku')`.
5. `env.ts`: las variables `VECTORIZAR_AL_ARRANCAR` y `SEMBRAR_DATOS_DEMO` (`'true' | 'false'`, por defecto `true`, transformadas a boolean). Agregarlas también a `.env.example`.
6. `productos.seed.ts`: inyectar `ProductosVectorizacion` y `ConfigService`. El catálogo de demo se siembra solo si `SEMBRAR_DATOS_DEMO` lo permite, y al final viene el backfill:
   ```ts
   // En una tienda real (SEMBRAR_DATOS_DEMO=false) no se agregan productos de demo.
   if (this.config.get('SEMBRAR_DATOS_DEMO', { infer: true })) await this.sembrar();
   if (this.config.get('VECTORIZAR_AL_ARRANCAR', { infer: true })) {
     void this.vectorizacion
       .backfill()
       .catch((error: Error) => this.logger.warn(`Backfill al arrancar falló: ${error.message}`));
   }
   ```
7. Reiniciar `npm run start:dev`. En el log: `Lote 1: 50 productos vectorizados (hasta …)` y `Lote 2: 59 productos vectorizados (hasta …)`.
8. `curl -s localhost:3000/productos/vectorizacion` → `{"modelo":"mock/bolsa-de-palabras","total":59,"vectorizados":59,"pendientes":0}`.
9. Demo de "solo lo pendiente":
   ```bash
   docker compose exec db psql -U postgres -d tienda -c "UPDATE productos SET embedding = NULL WHERE sku LIKE 'LIN-%'"
   curl -s localhost:3000/productos/vectorizacion   # pendientes: 6
   ```
   Reiniciar la app → `Lote 1: 6 productos vectorizados (hasta LIN-…)`. No se volvió a pagar por los otros 53.

## Decir sí o sí
- Se pagina por llave (`sku > último`), no con OFFSET. Aquí OFFSET sería un error seguro: cada lote que guardas deja de estar pendiente, así que un `OFFSET 50` se saltaría justo los 50 siguientes. Con la llave, además, nunca se vuelve a pedir la misma fila.
- Cada lote va en su propia transacción y la llamada al proveedor queda fuera de ella: no tienes la base bloqueada mientras esperas a una API.
- "Pendiente" se define en SQL (sin vector, o con otro modelo), así que el proceso es idempotente: correrlo dos veces no cuesta el doble, y si se cae en el lote 7, lo hecho en los lotes 1 a 6 queda guardado y la siguiente corrida sigue desde ahí. Lo comprobamos con un test en la 5b.9.
- Al arrancar corre en segundo plano (`void`, con su propio `catch`): la API queda disponible al tiro y una falla del proveedor no tumba la app. Con millones de filas conviene `VECTORIZAR_AL_ARRANCAR=false` y correrlo como script (5b.6).
- `SEMBRAR_DATOS_DEMO=false` en una tienda real: el backfill vectoriza tu catálogo, sin mezclarle los 59 productos de demo.
- `GET /productos/vectorizacion` va antes de `GET /productos/:sku`: si no, Nest lo toma como un SKU llamado "vectorizacion" y responde 404.

## Cierre
- `GET /productos/vectorizacion` muestra `pendientes: 0`, y después del `UPDATE` el reinicio vectoriza solo esas 6 filas.
- "Ya está todo vectorizado. Pero la tienda sigue viva: mañana alguien cambia una descripción y ese vector queda mintiendo. Eso resolvemos ahora."
