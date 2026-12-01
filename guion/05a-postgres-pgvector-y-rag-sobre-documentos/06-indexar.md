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
