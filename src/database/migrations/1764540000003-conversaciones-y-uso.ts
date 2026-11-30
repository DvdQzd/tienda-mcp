import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ConversacionesYUso1764540000003 implements MigrationInterface {
  name = 'ConversacionesYUso1764540000003';

  async up(q: QueryRunner): Promise<void> {
    // Memoria del asistente: la conversación vive en la base, no en el modelo.
    await q.query(`
      CREATE TABLE conversaciones (
        id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
        creada_en  timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(`
      CREATE TABLE mensajes (
        id               serial      PRIMARY KEY,
        conversacion_id  uuid        NOT NULL REFERENCES conversaciones(id) ON DELETE CASCADE,
        rol              varchar(20) NOT NULL,
        -- El mensaje tal como lo entiende el AI SDK (texto, llamadas y resultados de tools).
        contenido        jsonb       NOT NULL,
        creado_en        timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(`CREATE INDEX mensajes_conversacion_idx ON mensajes (conversacion_id, id)`);

    // Control de costos: tokens gastados por día.
    await q.query(`
      CREATE TABLE uso_diario (
        fecha           date   PRIMARY KEY,
        tokens_entrada  bigint NOT NULL DEFAULT 0,
        tokens_salida   bigint NOT NULL DEFAULT 0
      )
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE uso_diario`);
    await q.query(`DROP TABLE mensajes`);
    await q.query(`DROP TABLE conversaciones`);
  }
}
