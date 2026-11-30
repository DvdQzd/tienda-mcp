import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Documentos1764540000001 implements MigrationInterface {
  name = 'Documentos1764540000001';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS vector`);
    await q.query(`
      CREATE TABLE documentos (
        id              serial       PRIMARY KEY,
        slug            varchar(80)  NOT NULL UNIQUE,
        titulo          varchar(200) NOT NULL,
        actualizado_en  timestamptz  NOT NULL DEFAULT now()
      )
    `);
    await q.query(`
      CREATE TABLE fragmentos (
        id            serial      PRIMARY KEY,
        documento_id  integer     NOT NULL REFERENCES documentos(id) ON DELETE CASCADE,
        orden         integer     NOT NULL,
        texto         text        NOT NULL,
        embedding     vector(768) NOT NULL
      )
    `);
    // Índice HNSW para búsqueda aproximada por distancia coseno.
    // TypeORM no sabe declararlo con decoradores: va en SQL.
    await q.query(`
      CREATE INDEX fragmentos_embedding_idx
        ON fragmentos USING hnsw (embedding vector_cosine_ops)
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE fragmentos`);
    await q.query(`DROP TABLE documentos`);
  }
}
