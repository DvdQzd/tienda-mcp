import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Productos1764540000000 implements MigrationInterface {
  name = 'Productos1764540000000';

  async up(q: QueryRunner): Promise<void> {
    // Para buscar sin importar tildes ("poleron" encuentra "Polerón").
    await q.query(`CREATE EXTENSION IF NOT EXISTS unaccent`);
    await q.query(`
      CREATE TABLE productos (
        sku          varchar(32)  PRIMARY KEY,
        nombre       varchar(120) NOT NULL,
        descripcion  text         NOT NULL DEFAULT '',
        categoria    varchar(20)  NOT NULL,
        talla        varchar(4)   NOT NULL,
        color        varchar(20)  NOT NULL,
        precio_clp   integer      NOT NULL CHECK (precio_clp > 0),
        -- La base garantiza que el stock nunca quede negativo, aunque el código falle.
        stock        integer      NOT NULL CHECK (stock >= 0)
      )
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE productos`);
  }
}
