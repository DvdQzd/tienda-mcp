import type { MigrationInterface, QueryRunner } from 'typeorm';

// Una fila por llamada al modelo (módulo 8): qué se pidió, cuánto tardó, cuánto costó
// y cómo terminó. Es la materia prima para responder "¿qué hizo el asistente?".
export class Trazas1764540000004 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(`
      CREATE TABLE trazas_llm (
        id             bigserial PRIMARY KEY,
        creado         timestamptz NOT NULL DEFAULT now(),
        request_id     text,
        origen         text,
        operacion      text NOT NULL,
        modelo         text NOT NULL,
        resultado      text NOT NULL,
        error          text,
        tokens_entrada integer NOT NULL DEFAULT 0,
        tokens_salida  integer NOT NULL DEFAULT 0,
        costo_usd      numeric(12, 6),
        duracion_ms    integer NOT NULL,
        pasos          integer NOT NULL DEFAULT 1,
        herramientas   text[] NOT NULL DEFAULT '{}',
        vista_previa   text
      )
    `);
    await queryRunner.query(`CREATE INDEX trazas_llm_creado ON trazas_llm (creado DESC)`);
    await queryRunner.query(`CREATE INDEX trazas_llm_request ON trazas_llm (request_id)`);
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query(`DROP TABLE trazas_llm`);
  }
}
