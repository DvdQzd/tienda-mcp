# 5a.1 Postgres con Docker y TypeORM

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 12 min · código: rama `modulo-05a`

**Objetivo:** levantar Postgres con pgvector y crear la tabla `productos` con una migración que la app aplica al arrancar.

## Antes de grabar
- Estado de partida: rama `modulo-04`, sin cambios.
- Docker Desktop corriendo y el puerto 5432 libre (si tienes un Postgres local, detenlo).
- Si ya habías levantado este compose antes, parte de cero con `docker compose down -v` (el script que crea `tienda_test` corre solo cuando se crea el volumen).
- `.env` del módulo 4; con `AI_PROVIDER=mock` basta.
- Archivos abiertos: `package.json`, `src/app.module.ts`, `src/config/env.ts`, `.env.example`.

## En pantalla
1. Crea `docker-compose.yml`: imagen `pgvector/pgvector:pg16`, usuario y clave `postgres`, base `tienda`, volumen `datos`, `./docker/init-db.sql` montado en `/docker-entrypoint-initdb.d/` y un `healthcheck` con `pg_isready`.
2. Crea `docker/init-db.sql` con una sola línea: `CREATE DATABASE tienda_test;`.
3. Corre `docker compose up -d` y luego `docker compose ps`: el servicio `db` aparece `healthy`.
4. Instala las dependencias: `npm install @nestjs/typeorm typeorm pg`. En `package.json` agrega los scripts:
   ```json
   "migration:run": "typeorm migration:run -d dist/database/data-source.js",
   "migration:revert": "typeorm migration:revert -d dist/database/data-source.js",
   "db:up": "docker compose up -d"
   ```
5. En `src/config/env.ts` agrega `DATABASE_URL: z.string().url().default(DATABASE_URL_DEV)`, con `DATABASE_URL_DEV = 'postgres://postgres:postgres@localhost:5432/tienda'`. Copia la misma línea a `.env.example`.
6. Crea `src/database/migrations/1764540000000-productos.ts`. Muestra el SQL: `CREATE EXTENSION IF NOT EXISTS unaccent`, la tabla `productos` con `CHECK (precio_clp > 0)` y `CHECK (stock >= 0)`, y el `down` con `DROP TABLE productos`.
7. Crea `src/database/opciones.ts`. Por ahora sin entidades (la de `Producto` llega en la 5a.2):
   ```ts
   import type { DataSourceOptions } from 'typeorm';
   import { Productos1764540000000 } from './migrations/1764540000000-productos';

   // Las mismas opciones para la app y para la CLI de TypeORM.
   export function opcionesBaseDeDatos(url: string): DataSourceOptions {
     return {
       type: 'postgres',
       url,
       entities: [],
       migrations: [Productos1764540000000],
       migrationsRun: true, // aplica las migraciones pendientes al arrancar
       synchronize: false, // el esquema lo definen las migraciones, nunca las entidades
     };
   }
   ```
8. Crea `src/database/database.module.ts` (`TypeOrmModule.forRootAsync` que lee `DATABASE_URL` desde `ConfigService`) y `src/database/data-source.ts` (el `DataSource` que usa la CLI). En `app.module.ts` importa `DatabaseModule` justo después de `ConfigModule`.
9. `npm run start:dev`: la app arranca y en el log aparece `TypeOrmCoreModule dependencies initialized`.
10. Comprueba en la base:
    ```bash
    docker compose exec db psql -U postgres -d tienda -c '\d productos'
    docker compose exec db psql -U postgres -d tienda -c 'SELECT name FROM migrations'
    ```
    Se ve la tabla con sus dos CHECK y la fila `Productos1764540000000`.
11. Ida y vuelta con la CLI: `npm run build && npm run migration:revert` (la tabla desaparece) y `npm run migration:run` (vuelve).

## Decir sí o sí
- El esquema lo definen las migraciones, nunca las entidades. `synchronize` puede borrar una columna en producción sin preguntar.
- Las migraciones son SQL explícito: lees exactamente lo que le va a pasar a la base.
- Las clases de migración (y luego las entidades) se listan a mano, sin patrones de archivos, así funciona igual compilado en `dist/` y en los tests, que corren desde `src/`.
- La app y la CLI usan las mismas opciones (`opcionesBaseDeDatos`): un solo lugar que mantener.
- La app aplica las migraciones pendientes al arrancar (`migrationsRun`). La CLI sirve para revertir, y trabaja sobre `dist/`: por eso va `npm run build` antes.
- Usamos la imagen de pgvector desde ya, aunque `productos` todavía no tenga vectores: así 5a y 5b trabajan sobre la misma base.
- Los productos todavía viven en memoria. En la lección siguiente pasan a esta tabla.

## Cierre
- `npm run build` termina sin errores y `\d productos` muestra la tabla.
- "Ya tenemos la tabla, pero nadie la usa. En la próxima lección el `ProductosService` deja la memoria y pasa a Postgres."
