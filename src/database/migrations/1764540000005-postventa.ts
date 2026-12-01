import type { MigrationInterface, QueryRunner } from 'typeorm';

// Proyecto final (módulo 9): pedidos, solicitudes de cambio o devolución, y la bandeja
// de notificaciones que el worker "envía" a los clientes.
export class Postventa1764540000005 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(`
      CREATE TABLE pedidos (
        numero       text PRIMARY KEY,
        email        text NOT NULL,
        estado       text NOT NULL CHECK (estado IN ('pagado', 'despachado', 'entregado')),
        creado_en    timestamptz NOT NULL DEFAULT now(),
        entregado_en date,
        total_clp    integer NOT NULL CHECK (total_clp >= 0)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE items_pedido (
        id            serial PRIMARY KEY,
        pedido_numero text NOT NULL REFERENCES pedidos(numero) ON DELETE CASCADE,
        sku           text NOT NULL,
        nombre        text NOT NULL,
        cantidad      integer NOT NULL CHECK (cantidad > 0),
        precio_clp    integer NOT NULL CHECK (precio_clp >= 0),
        en_oferta     boolean NOT NULL DEFAULT false
      )
    `);
    await queryRunner.query(`
      CREATE TABLE solicitudes_postventa (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        pedido_numero text NOT NULL REFERENCES pedidos(numero) ON DELETE CASCADE,
        tipo          text NOT NULL CHECK (tipo IN ('cambio', 'devolucion')),
        skus          text[] NOT NULL,
        motivo        text NOT NULL,
        falla         boolean NOT NULL DEFAULT false,
        estado        text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
        nota          text,
        creada_en     timestamptz NOT NULL DEFAULT now(),
        resuelta_en   timestamptz,
        resuelta_por  text
      )
    `);
    // Una sola solicitud pendiente por pedido: la base lo garantiza aunque lleguen dos a la vez.
    await queryRunner.query(
      `CREATE UNIQUE INDEX solicitudes_una_pendiente ON solicitudes_postventa (pedido_numero) WHERE estado = 'pendiente'`,
    );
    await queryRunner.query(`
      CREATE TABLE notificaciones (
        id         bigserial PRIMARY KEY,
        email      text NOT NULL,
        asunto     text NOT NULL,
        cuerpo     text NOT NULL,
        referencia text NOT NULL UNIQUE,
        creada_en  timestamptz NOT NULL DEFAULT now()
      )
    `);
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query(`DROP TABLE notificaciones`);
    await queryRunner.query(`DROP TABLE solicitudes_postventa`);
    await queryRunner.query(`DROP TABLE items_pedido`);
    await queryRunner.query(`DROP TABLE pedidos`);
  }
}
