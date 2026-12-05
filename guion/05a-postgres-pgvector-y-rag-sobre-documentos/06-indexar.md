# 5a.6 Indexar

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 12 min · código: rama `modulo-05a`

**Objetivo:** vectorizar las políticas y guardarlas en Postgres en una transacción, con un índice HNSW para buscarlas rápido.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 5a.5.
- `docker compose up -d` con `db` en estado `healthy`.
- `.env` con `EMBEDDINGS_PROVIDER=mock` y `STAFF_API_KEY` de al menos 16 caracteres (por ejemplo `STAFF_API_KEY=clave-del-equipo-local`).
- Una terminal con `psql`: `docker compose exec db psql -U postgres -d tienda`.
- Archivos abiertos: `src/database/opciones.ts`, `src/documentos/fragmento.entity.ts`, `src/asistente/asistente.module.ts`, `src/app.module.ts`.

## En pantalla
1. Crea la migración `src/database/migrations/1764540000001-documentos.ts`:
   - `CREATE EXTENSION IF NOT EXISTS vector`.
   - `documentos`: `id`, `slug` único, `titulo`, `actualizado_en`.
   - `fragmentos`: `documento_id` con `REFERENCES documentos(id) ON DELETE CASCADE`, `orden`, `texto` y `embedding vector(768) NOT NULL`.
   - El índice: `CREATE INDEX fragmentos_embedding_idx ON fragmentos USING hnsw (embedding vector_cosine_ops)`.
   - `down`: borra `fragmentos` y después `documentos`.
2. Crea `documento.entity.ts` (`slug`, `titulo`, `@UpdateDateColumn` en `actualizado_en`, `@OneToMany` a fragmentos) y completa `fragmento.entity.ts` debajo de la constante: `@ManyToOne` con `@JoinColumn({ name: 'documento_id' })` y `@Column('vector', { length: DIMENSION_EMBEDDINGS, select: false })`.
3. En `opciones.ts` agrega `Documento`, `Fragmento` y `Documentos1764540000001`.
4. Crea `src/documentos/documentos.service.ts` con tres métodos (la búsqueda llega en la 5a.7):
   - `indexar(slug, markdown)`: `fragmentar` → `embeddings.vectorizar(fragmentos)` **fuera** de la transacción → dentro de `this.db.transaction`: `upsert` del documento por `slug`, `findOneByOrFail`, `delete` de sus fragmentos e `insert` de los nuevos con su `embedding`.
   - `indexarCarpeta()`: lee `docs/politicas/*.md` en orden alfabético; el slug es el nombre del archivo. Al final borra los documentos cuyo slug ya no está en la carpeta (`DELETE FROM documentos WHERE slug <> ALL($1::text[])`; sus fragmentos se van en cascada).
   - `cantidad()`: cuántos documentos hay.
5. `AccesoService` pasa a un módulo global: crea `src/common/common.module.ts` con `@Global()`, impórtalo en `AppModule` y quita `AccesoService` de los `providers` de `AsistenteModule`.
6. Crea `documentos.controller.ts` solo con `POST /documentos/indexar`: sin `x-staff-key` válida responde 403.
7. Crea `documentos.seed.ts` (en `onApplicationBootstrap`, si `cantidad()` es 0, llama a `indexarCarpeta()`) y `documentos.module.ts` con el controlador, el service y el seed. Importa `DocumentosModule` en `AppModule`.
8. `npm run start:dev`. En el log aparecen cinco líneas, una por documento:
   ```
   Indexado "Cambios y devoluciones" (5 fragmentos)
   Indexado "Cuidado de las prendas" (4 fragmentos)
   Indexado "Despacho" (4 fragmentos)
   Indexado "Guía de tallas" (3 fragmentos)
   Indexado "Medios de pago" (4 fragmentos)
   ```
9. En `psql`:
   ```sql
   SELECT d.slug, count(*) FROM fragmentos f JOIN documentos d ON d.id = f.documento_id
    GROUP BY d.slug ORDER BY d.slug;
   \d fragmentos
   ```
   Cinco filas que suman 20 fragmentos, y en `\d` el índice `hnsw (embedding vector_cosine_ops)`.
10. Re-indexar:
    ```bash
    curl -i -X POST localhost:3000/documentos/indexar                                         # 403
    curl -X POST localhost:3000/documentos/indexar -H 'x-staff-key: clave-del-equipo-local'   # 201
    ```
    La respuesta es un arreglo de 5 `{ slug, titulo, fragmentos }`. Repite la consulta del paso 9: siguen siendo 20, no 40.

## Decir sí o sí
- La llamada al proveedor queda fuera de la transacción, para no tener la base bloqueada mientras se espera a una API.
- La transacción asegura que un documento nunca queda a medio indexar: si algo falla, quedan los fragmentos anteriores.
- TypeORM no sabe declarar un índice HNSW con decoradores, por eso va en la migración. HNSW es un índice aproximado: muy rápido, y a cambio puede saltarse algún vecino.
- El índice usa `vector_cosine_ops`, que corresponde al operador `<=>` de distancia coseno. Si buscas con otro operador, Postgres no usa el índice.
- `select: false` en `embedding`: los 768 números no viajan en cada consulta de TypeORM.
- Re-indexar cuesta tokens, así que `POST /documentos/indexar` es solo para el equipo.
- Si borras o renombras una política, re-indexar la saca de la base: si no, el asistente seguiría citando una política que ya no existe.
- El seed indexa solo si no hay documentos. Si cambias el texto de una política, o cambias `EMBEDDINGS_PROVIDER`, tienes que llamar a `POST /documentos/indexar`. En la 5b.6 la app detecta sola el cambio de modelo; un cambio de texto sigue pidiendo re-indexar a mano.

## Cierre
- `npm run build` sin errores y la consulta del paso 9 da 20 fragmentos, también después de re-indexar.
- "Los vectores ya están en la base. En la próxima lección les hacemos preguntas."

## A fondo

### La migración, línea por línea
- `CREATE EXTENSION IF NOT EXISTS vector` activa pgvector en la base `tienda`. Trae el tipo `vector`, los operadores de distancia y los métodos de índice `hnsw` e `ivfflat`. Si falta, el `CREATE TABLE` falla con `type "vector" does not exist`.
- `documentos.slug` es `UNIQUE`: es el nombre del archivo y la clave que usa el `upsert`. El `id` `serial` es un entero con secuencia, útil para las claves foráneas.
- `fragmentos.documento_id ... REFERENCES documentos(id) ON DELETE CASCADE`: al borrar un documento, Postgres borra sus fragmentos. Lo usa `indexarCarpeta` para sacar políticas eliminadas. El `onDelete: 'CASCADE'` del decorador `@ManyToOne` no crea nada (no hay `synchronize`); el que manda es el de la migración.
- `embedding vector(768) NOT NULL`: el `(768)` fija la dimensión. Insertar otro largo falla con `expected 768 dimensions, not ...`.
- El índice: `USING hnsw (embedding vector_cosine_ops)`. `vector_cosine_ops` es la clase de operadores: le dice al índice qué distancia usar. Solo sirve para consultas que ordenan por `<=>`.

TypeORM no puede declarar este índice: el tipo de `@Index` en la versión 1.1.3 solo acepta `btree`, `hash`, `gist`, `spgist`, `gin` y `brin`, y no tiene forma de indicar la clase de operadores.

### Cómo funciona HNSW, en intuición
Buscar el vecino más cercano de forma exacta obliga a comparar la pregunta con todas las filas. Con 20 fragmentos da igual. Con dos millones, cada búsqueda lee dos millones de vectores de 3 KB.

HNSW (Hierarchical Navigable Small World) arma un grafo: cada vector es un nodo unido a algunos de sus vecinos cercanos. Y lo arma en capas, como un mapa de carreteras:
- **Capa de arriba:** pocos nodos, unidos por conexiones largas. Como las autopistas entre ciudades.
- **Capas intermedias:** más nodos y conexiones más cortas. Las rutas regionales.
- **Capa base:** todos los nodos, con conexiones a sus vecinos más cercanos. Las calles del barrio.

Para buscar, parte de un nodo de entrada en la capa de arriba. Salta al vecino más cercano a la pregunta mientras eso lo acerque. Cuando ya no mejora, baja una capa y repite. En la capa base hace una búsqueda más amplia, guardando una lista de los mejores candidatos, y devuelve los más cercanos. Revisa unos cientos de nodos en vez de millones.

Al insertar, cada nodo recibe al azar una capa máxima (la mayoría se queda solo en la base, pocos llegan arriba). Luego se busca su lugar en el grafo y se conecta con sus vecinos más cercanos en cada capa.

Es aproximado porque el recorrido es "codicioso": siempre va hacia lo que parece mejor en ese momento. A veces el vecino real queda en una zona a la que el camino no llegó. La proporción de vecinos reales que sí encuentra se llama recall.

### Los parámetros
Se fijan al crear el índice; aquí usamos los valores por defecto de pgvector:

```sql
CREATE INDEX fragmentos_embedding_idx
  ON fragmentos USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

- `m` (16): cuántas conexiones tiene cada nodo por capa. Más conexiones dan mejor recall, pero el índice ocupa más y se construye más lento.
- `ef_construction` (64): el tamaño de la lista de candidatos al buscar dónde conectar un nodo nuevo. Más alto da un grafo mejor y un build más lento.
- `hnsw.ef_search` (40): el equivalente al consultar. Se cambia por sesión, no en el índice. Lo vemos en la 5a.7.

La alternativa de pgvector es IVFFlat: agrupa los vectores en listas y busca solo en las listas más cercanas. Se construye más rápido y ocupa menos, pero necesita datos antes de crear el índice y, según la documentación de pgvector, tiene peor relación velocidad-recall que HNSW. HNSW se puede crear con la tabla vacía, que es lo que hace esta migración.

Cada `INSERT` en `fragmentos` también actualiza el grafo. Para 20 filas no se nota; para cargas de millones, pgvector recomienda crear el índice después de cargar los datos.

### Qué hace `indexar` contra la base
`embeddings.vectorizar(fragmentos)` va primero y fuera de la transacción. Con el mock son microsegundos; con un proveedor real pueden ser segundos. Si falla, la base ni se enteró.

Luego, dentro de `this.db.transaction`, TypeORM toma una conexión del pool y manda más o menos esto:

```sql
BEGIN;
INSERT INTO "documentos"("slug", "titulo", "actualizado_en") VALUES ($1, $2, DEFAULT)
  ON CONFLICT ("slug") DO UPDATE
  SET "slug" = EXCLUDED."slug", "titulo" = EXCLUDED."titulo", "actualizado_en" = DEFAULT;
SELECT ... FROM "documentos" WHERE "slug" = $1 LIMIT 1;
DELETE FROM "fragmentos" WHERE "documento_id" = $1;
INSERT INTO "fragmentos"("documento_id", "orden", "texto", "embedding")
  VALUES ($1, $2, $3, $4), ($5, $6, $7, $8), ...;
COMMIT;
```

Detalles:
- El `upsert` agrega `actualizado_en = DEFAULT` porque la columna es `@UpdateDateColumn`. Así la fecha cambia en cada re-indexación.
- `findOneByOrFail` trae el `id`, que hace falta para los fragmentos. Si no existe, lanza un error y la transacción hace `ROLLBACK`.
- Para la columna `vector`, TypeORM convierte el `number[]` al texto `[0.1,0.2,...]` que entiende pgvector, y al leer lo convierte de vuelta.
- Si cualquier sentencia falla, el callback lanza, TypeORM hace `ROLLBACK` y quedan los fragmentos anteriores.

El `upsert` también ordena las re-indexaciones simultáneas. `INSERT ... ON CONFLICT DO UPDATE` bloquea la fila del documento hasta el commit, así que un segundo `indexar` del mismo slug espera en esa sentencia. Cuando sigue, su `DELETE` ya ve los fragmentos que dejó el primero y los reemplaza. No terminas con 40 fragmentos.

### `indexarCarpeta` y el seed
Recorre los archivos en orden alfabético, uno por uno. Son 5 llamadas a `embedMany`, una por documento, cada una con 3 a 5 textos.

Al final borra lo que ya no está con `slug <> ALL($1::text[])`. El driver `pg` convierte el arreglo de JavaScript en un arreglo de Postgres. `<> ALL` es verdadero cuando el slug es distinto de todos los vigentes. Con un arreglo vacío también es verdadero, así que una carpeta vacía borra todos los documentos, que es lo coherente.

`DocumentosSeed` indexa en `onApplicationBootstrap` solo si no hay documentos. Con un proveedor real, eso significa que el primer arranque llama a la API. Si la key es inválida, el error sale en el arranque y la app no levanta: es mejor enterarse ahí que en la primera pregunta.

### Por qué `CommonModule` global
`AccesoService` ahora lo usan `AsistenteController` y `DocumentosController`, en módulos distintos. Si lo declaras en `providers` de los dos, Nest crea dos instancias. Funciona porque no guarda estado, pero es fácil olvidar uno. `@Global()` con `exports` lo deja disponible en toda la app con una sola instancia, igual que `LlmModule`.

### Errores típicos
- `type "vector" does not exist`: la migración corrió sobre una imagen de Postgres sin pgvector. Revisa que el compose use `pgvector/pgvector:pg16`.
- `expected 768 dimensions, not 1536`: el proveedor devolvió otra dimensión.
- Un error de pgvector al crear el índice que dice que la columna tiene más de 2000 dimensiones: HNSW sobre `vector` acepta hasta 2000. Baja la dimensión (o usa `halfvec`, que acepta hasta 4000).
- 40 fragmentos en vez de 20 después de re-indexar: el `delete` quedó fuera de la transacción o filtrando mal.
- 403 en `POST /documentos/indexar` con la clave que crees correcta: el header no coincide con `STAFF_API_KEY`, o no hay `STAFF_API_KEY` definida (sin clave, `esEquipo` siempre responde `false`). Si cambiaste el `.env`, reinicia la app.

### Para leer más
- https://github.com/pgvector/pgvector
- https://www.postgresql.org/docs/16/sql-insert.html
- https://arxiv.org/abs/1603.09320
