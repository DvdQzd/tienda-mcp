# 5b.3 La migración

> Módulo 5b · Vectorizar tu base de datos existente · 8 min · código: rama `modulo-05b`

**Objetivo:** agregar `embedding`, `embedding_hash` y `embedding_modelo` a `productos` con una migración nueva, sin bloquear ni romper la tienda.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.2.
- `docker compose up -d`. App detenida (se levanta al final).
- Abiertos: `src/database/migrations/` (las dos migraciones del 5a), `src/database/opciones.ts`, `src/productos/producto.entity.ts`, `src/productos/productos.service.ts`.

## En pantalla
1. Crear `src/database/migrations/1764540000002-embeddings-productos.ts`. Lo importante del `up`:
   ```ts
   await q.query(`
     ALTER TABLE productos
       ADD COLUMN embedding         vector(768),
       ADD COLUMN embedding_hash    varchar(64),
       ADD COLUMN embedding_modelo  varchar(120)
   `);
   await q.query(`
     CREATE INDEX productos_embedding_idx
       ON productos USING hnsw (embedding vector_cosine_ops)
   `);
   // Lo mismo para las políticas: saber con qué modelo se indexó cada documento.
   await q.query(`ALTER TABLE documentos ADD COLUMN embedding_modelo varchar(120)`);
   ```
   Explicar cada columna: el vector, el hash del texto que se vectorizó (5b.2) y con qué modelo se generó (5b.6). Mostrar también el `down`, que deshace todo en orden inverso.
2. Registrarla en `opciones.ts`: agregar `EmbeddingsProductos1764540000002` al arreglo `migrations`.
3. En `producto.entity.ts`, las tres columnas con `select: false`:
   ```ts
   @Column('vector', { length: DIMENSION_EMBEDDINGS, nullable: true, select: false })
   embedding?: number[] | null;

   @Column({ name: 'embedding_hash', type: 'varchar', length: 64, nullable: true, select: false })
   embeddingHash?: string | null;

   @Column({ name: 'embedding_modelo', type: 'varchar', length: 120, nullable: true, select: false })
   embeddingModelo?: string | null;
   ```
   (`DIMENSION_EMBEDDINGS` se importa de `../documentos/fragmento.entity`: el mismo 768 del 5a.)
4. En `productos.service.ts`, `ajustarStock()`: cambiar `.returning('*')` por columnas explícitas.
   ```ts
   // Columnas explícitas: con '*' viajaría también el embedding (768 números).
   .returning(['sku', 'nombre', 'descripcion', 'categoria', 'talla', 'color', 'precio_clp', 'stock'])
   ```
5. `npm run start:dev` (con `migrationsRun: true` la migración corre sola al arrancar). En otra terminal:
   ```bash
   docker compose exec db psql -U postgres -d tienda -c '\d productos'
   ```
   → aparecen las tres columnas nuevas y el índice `productos_embedding_idx` (hnsw).
6. `curl -s localhost:3000/productos/POL-NEG-M` → el JSON de siempre, sin `embedding`.

## Decir sí o sí
- Las columnas nacen vacías (NULL, sin default), así que agregarlas es casi instantáneo: Postgres no reescribe la tabla. El trabajo pesado (llamar al proveedor) va después, en el backfill.
- "Casi": `ALTER TABLE` pide un lock exclusivo por un instante. En producción, si hay una consulta larga corriendo, se queda esperando y bloquea a las que vienen detrás; por eso se suele correr con un `lock_timeout` corto.
- El índice HNSW se crea sobre filas sin vector, así que también es rápido. Con una tabla gigante ya vectorizada convendría `CREATE INDEX CONCURRENTLY`, en una migración aparte.
- Las columnas son `select: false`: un listado de productos no debe arrastrar 768 números por fila. Pero `select: false` no aplica a un `RETURNING *` escrito a mano: por eso el cambio en `ajustarStock()`.
- Nunca edites una migración que ya corrió: crea una nueva. Mientras escribía este módulo edité una ya aplicada, y la app no arrancó porque la base no tenía la columna nueva.

## Cierre
- La app arranca, `\d productos` muestra las columnas y el índice, y `GET /productos/POL-NEG-M` no trae `embedding`.
- "Tenemos 59 filas con la columna vacía. En la próxima lección las llenamos, por lotes y sin miedo a que se corte a la mitad."
