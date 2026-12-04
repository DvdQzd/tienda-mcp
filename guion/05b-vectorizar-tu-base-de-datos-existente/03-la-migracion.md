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

## A fondo

### Qué hace Postgres con `ADD COLUMN`
Una tabla en Postgres es un archivo con filas. Agregar una columna podría obligar a reescribir cada fila, pero no siempre pasa.

La documentación de `ALTER TABLE` lo dice explícito: si la columna no tiene constraints, el default es NULL y no hace falta reescribir la tabla. Desde Postgres 11, tampoco con un default no volátil (como `DEFAULT 'x'`), porque el valor se guarda en el catálogo. Lo que sí reescribe todo es un default volátil (`clock_timestamp()`), una columna generada almacenada o una identity.

Nuestras tres columnas nacen sin default. El cambio toca solo el catálogo y es casi instantáneo, tenga la tabla 59 filas o 50 millones.

Las tres van en un solo `ALTER TABLE` con tres `ADD COLUMN`. Es una sentencia, un lock y un cambio de catálogo.

### El lock que nadie ve venir
"Casi instantáneo" no es "sin costo". `ALTER TABLE` toma un lock `ACCESS EXCLUSIVE`, que choca con todo, incluso con un `SELECT`.

El problema real es la fila de espera:

1. Hay un reporte largo leyendo `productos` (tiene un lock `ACCESS SHARE`).
2. Llega el `ALTER TABLE`. No puede entrar y se pone a esperar.
3. Llegan los `SELECT` normales de la tienda. Tampoco pueden entrar: están detrás del `ALTER`, que pide un lock incompatible.
4. La tienda se congela hasta que termine el reporte, aunque el `ALTER` en sí dure milisegundos.

La defensa típica es un `lock_timeout` corto: si no consigue el lock en unos segundos, falla y lo reintentas después. Se puede poner al principio del `up()` con `SET LOCAL lock_timeout = '5s'`, porque las migraciones corren dentro de una transacción (ver más abajo). Eso no está en el código del curso; es lo que agregarías en producción.

### El índice HNSW
HNSW (Hierarchical Navigable Small World) es un grafo: cada vector se conecta con algunos vecinos cercanos, en varias capas. Para buscar, pgvector entra por arriba y va saltando hacia vecinos cada vez más cercanos. Es una búsqueda **aproximada**: muy rápida, pero puede perderse algún vecino real.

`vector_cosine_ops` dice qué distancia acelera el índice: la de coseno, el operador `<=>`. Si consultas con `<->` (distancia euclidiana), el índice no sirve y Postgres recorre la tabla.

Según el README de pgvector, los vectores NULL no se indexan. Por eso crear el índice ahora, con las 59 filas en NULL, es inmediato. Después, cada `UPDATE` que llena un `embedding` también inserta ese vector en el grafo: el índice se construye de a poco durante el backfill.

### `CREATE INDEX` normal vs `CONCURRENTLY`
Un `CREATE INDEX` normal bloquea las escrituras (no las lecturas) hasta terminar. Sobre una tabla vacía de vectores no importa. Sobre millones de filas ya vectorizadas puede tardar minutos, y la tienda no podría vender en ese tiempo.

`CREATE INDEX CONCURRENTLY` no bloquea escrituras. A cambio hace dos pasadas, tarda más y tiene una restricción importante: no puede correr dentro de una transacción.

Esto choca con TypeORM. Por defecto (`migrationsTransactionMode: 'all'`), todas las migraciones pendientes corren en una sola transacción. La migración puede declarar `transaction = false` (está en `MigrationInterface`), pero en modo `'all'` TypeORM 1.1.3 lo rechaza con `ForbiddenTransactionModeOverrideError`. Para usar `CONCURRENTLY` necesitas `migrationsTransactionMode: 'each'` en las opciones y `transaction = false` en esa migración. Por eso el guion dice "en una migración aparte".

### La columna en `documentos`
`documentos.embedding_modelo` va en la misma migración, aunque se usa recién en la 5b.6. Los documentos que ya existían quedan con NULL. Eso es justo lo que se quiere: en la 5b.6, `IS DISTINCT FROM` trata ese NULL como "otro modelo" y las políticas se re-indexan solas.

El `down()` deshace en orden inverso: primero la columna de `documentos`, después el índice y al final las columnas de `productos`. Borrar la columna `embedding` borraría el índice igual, pero hacerlo explícito deja claro qué se revierte.

### `select: false` y lo que no cubre
Con `select: false`, TypeORM deja la columna fuera de `find()`, `findOneBy()` y `getMany()`, salvo que la pidas con `addSelect('p.embedding')`. `porSku()` y `GET /productos` no la traen nunca.

Un `embedding` en texto son 768 números con decimales: varios KB por fila. Un listado de 59 productos arrastraría cientos de KB que nadie usa.

`select: false` es una regla del mapeo de entidades. `RETURNING *` lo escribe la consulta y Postgres lo cumple al pie de la letra: devuelve todas las columnas, incluido el vector. Por eso `ajustarStock()` pasa a nombrar las columnas.

Cuando TypeORM sí hidrata la columna, el driver de Postgres convierte el texto `[0.1,0.2,...]` en `number[]`. Al escribir hace lo inverso: un `number[]` se manda como `'[0.1,0.2,...]'` (`PostgresDriver.preparePersistentValue`, para los tipos `vector` y `halfvec`).

### Cómo sabe TypeORM qué migraciones faltan
Con `migrationsRun: true`, al arrancar TypeORM lee la tabla `migrations` y ejecuta las clases de `opciones.ts` cuyo nombre no aparece ahí. Al terminar, registra el nombre y el timestamp.

No guarda el contenido ni un checksum. Si editas una migración que ya corrió, TypeORM la ve como "ya aplicada" y no hace nada. Esa es la anécdota de la lección: la columna nueva nunca se creó y la app falló al consultarla.

### Errores típicos
- **`column p.embedding does not exist`** (o `embedding_modelo`): la migración no corrió. Revisa que esté en el arreglo `migrations` de `opciones.ts` y que no hayas editado una ya aplicada.
- **`type "vector" does not exist`**: falta la extensión. La crea la migración del 5a (`CREATE EXTENSION IF NOT EXISTS vector`); si la base es nueva y esa no corrió, falla esta.
- **Un vector de otra dimensión**: si el proveedor devuelve 1536 números, Postgres rechaza el `UPDATE` con un error del tipo `expected 768 dimensions, not 1536`. Por eso `EmbeddingsService` pide `dimensions: 768`.
- **La app tarda en arrancar en producción**: el `ALTER TABLE` está esperando un lock. Mira `pg_stat_activity` para ver quién lo tiene.

### Para leer más
- https://www.postgresql.org/docs/current/sql-altertable.html
- https://www.postgresql.org/docs/current/sql-createindex.html
- https://github.com/pgvector/pgvector
- https://typeorm.io/docs/migrations/why
