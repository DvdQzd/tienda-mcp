import type { MigrationInterface, QueryRunner } from 'typeorm';

// Vectorizar una tabla que ya existe: columnas nuevas, NULL al principio.
// Las filas se vectorizan después, por lotes (backfill), sin bloquear la tabla.
export class EmbeddingsProductos1764540000002 implements MigrationInterface {
  name = 'EmbeddingsProductos1764540000002';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE productos
        ADD COLUMN embedding         vector(768),
        -- Hash del texto y del modelo con que se generó el vector: permite comprobar
        -- que el vector corresponde al texto actual. Ninguna decisión lo lee (ver 5b.2).
        ADD COLUMN embedding_hash    varchar(64),
        -- Con qué modelo se vectorizó: si cambias de modelo, todo queda pendiente.
        ADD COLUMN embedding_modelo  varchar(120)
    `);
    await q.query(`
      CREATE INDEX productos_embedding_idx
        ON productos USING hnsw (embedding vector_cosine_ops)
    `);
    // Lo mismo para las políticas: saber con qué modelo se indexó cada documento.
    await q.query(`ALTER TABLE documentos ADD COLUMN embedding_modelo varchar(120)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE documentos DROP COLUMN embedding_modelo`);
    await q.query(`DROP INDEX productos_embedding_idx`);
    await q.query(`
      ALTER TABLE productos
        DROP COLUMN embedding,
        DROP COLUMN embedding_hash,
        DROP COLUMN embedding_modelo
    `);
  }
}
