import type { MigrationInterface, QueryRunner } from 'typeorm';

// Registro de cada ajuste de stock (quién lo pidió y por qué) y llave de idempotencia:
// la misma llamada a herramienta (referencia = toolCallId, o la clave del cliente MCP) nunca
// suma dos veces, aunque una aprobación se repita o un cliente reintente.
export class AjustesStock1764540000006 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(`
      CREATE TABLE ajustes_stock (
        id         bigserial PRIMARY KEY,
        referencia text UNIQUE,
        sku        text NOT NULL,
        cantidad   integer NOT NULL,
        motivo     text NOT NULL,
        creado_en  timestamptz NOT NULL DEFAULT now()
      )
    `);
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query(`DROP TABLE ajustes_stock`);
  }
}
