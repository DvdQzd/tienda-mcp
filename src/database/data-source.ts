import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { opcionesBaseDeDatos } from './opciones';

// Para la CLI de TypeORM (npm run migration:run / migration:revert, sobre dist/).
export default new DataSource(
  opcionesBaseDeDatos(
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/tienda',
  ),
);
