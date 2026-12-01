import type { MigrationInterface, QueryRunner } from 'typeorm';

// Avisos que todavía no se envían. Se insertan en la misma transacción que crea o resuelve la
// solicitud: si Redis falla justo después, el aviso queda aquí y el relevo lo vuelve a encolar.
// El worker lo borra en la misma transacción que deja el correo en notificaciones.
export class AvisosPendientes1764540000007 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(`
      CREATE TABLE avisos_pendientes (
        referencia   text PRIMARY KEY,
        solicitud_id uuid NOT NULL REFERENCES solicitudes_postventa(id) ON DELETE CASCADE,
        evento       text NOT NULL CHECK (evento IN ('creada', 'aprobada', 'rechazada')),
        creado_en    timestamptz NOT NULL DEFAULT now()
      )
    `);
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query(`DROP TABLE avisos_pendientes`);
  }
}
