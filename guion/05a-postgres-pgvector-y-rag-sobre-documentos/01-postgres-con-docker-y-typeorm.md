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

## A fondo

### Qué levanta el `docker-compose.yml`
El servicio `db` usa la imagen `pgvector/pgvector:pg16`. Es Postgres 16 oficial con la extensión pgvector ya compilada. Tenerla instalada no la activa: cada base tiene que correr `CREATE EXTENSION vector`, y eso lo hace la migración de la 5a.6.

Las variables `POSTGRES_USER`, `POSTGRES_PASSWORD` y `POSTGRES_DB` solo actúan la primera vez, cuando el contenedor encuentra la carpeta de datos vacía. En ese primer arranque crea el usuario `postgres`, la base `tienda` y corre los scripts de `/docker-entrypoint-initdb.d/`. Ahí se ejecuta `docker/init-db.sql`, que crea `tienda_test`.

Los datos viven en el volumen con nombre `datos`. Por eso sobreviven a `docker compose down` y a reiniciar el computador. `docker compose down -v` borra el volumen, y el siguiente `up` vuelve a inicializar todo. Si cambias `init-db.sql` y no borras el volumen, el cambio no se aplica nunca: es la causa típica de `database "tienda_test" does not exist`.

El `healthcheck` corre `pg_isready -U postgres` cada 5 segundos. `pg_isready` solo pregunta si el servidor acepta conexiones; no prueba usuario ni clave. `docker compose ps` muestra `healthy` cuando pasa. La app corre fuera de Docker, así que nadie la hace esperar: si la arrancas antes de que la base esté lista, `@nestjs/typeorm` reintenta. Con sus valores por defecto (versión 12.0.3) son 10 intentos, cada 3 segundos, y en el log ves `Unable to connect to the database. Retrying (1)...`.

### Cómo arranca la conexión en Nest
`TypeOrmModule.forRootAsync` registra un provider que espera a `ConfigService`, llama a tu `useFactory` y con esas opciones crea un `DataSource` de TypeORM. Luego llama a `initialize()`, que hace esto en orden:

1. Abre un pool de conexiones con el driver `pg`.
2. Instala extensiones que detecta en las entidades. Por ejemplo, si una entidad tiene una columna `vector`, TypeORM intenta `CREATE EXTENSION IF NOT EXISTS "vector"` por su cuenta (`installExtensions` viene activado por defecto). Igual lo declaramos en la migración: el esquema tiene que poder reconstruirse solo con las migraciones.
3. Si `migrationsRun` es `true`, corre las migraciones pendientes.
4. Si `synchronize` es `true`, compara entidades con tablas y altera el esquema. Aquí está en `false`.

Todo esto pasa mientras Nest construye los módulos, antes de que la app escuche en el puerto. Un detalle que confunde: el reintento de `@nestjs/typeorm` envuelve todo `initialize()`. Si una migración tiene un error de SQL, el log dice `Unable to connect to the database. Retrying...` aunque la conexión esté bien. Lee el stack que viene debajo: ahí está el error real de Postgres.

### Qué hace TypeORM con las migraciones
TypeORM crea la tabla `migrations` con tres columnas: `id`, `timestamp` y `name`. Cada fila es una migración ya aplicada.

El orden sale del nombre de la clase. TypeORM toma los últimos 13 dígitos (`1764540000000`) como un timestamp en milisegundos y ordena por ese número. Si la clase no termina en 13 dígitos, falla con `migration name is wrong. Migration class name should have a JavaScript timestamp appended`.

Al arrancar, compara la lista de clases de `opciones.ts` con las filas de `migrations`. Las que faltan son las pendientes. Con el modo por defecto (`migrationsTransactionMode: 'all'`) corre todas las pendientes dentro de una sola transacción. Postgres permite DDL transaccional: si el `CREATE TABLE` de la segunda migración falla, también se deshace la primera y no queda nada a medias.

`migration:revert` deshace solo la última migración aplicada: ejecuta su `down` y borra su fila. Para deshacer dos, lo corres dos veces. La CLI también tiene `migration:show`, que lista cuáles están aplicadas.

### Por qué no `synchronize`
`synchronize` mira las entidades y genera `ALTER TABLE` para que la base calce. No sabe de intenciones. Si renombras la propiedad `precioClp` a `precio`, ve una columna que sobra y otra que falta: borra una y crea la otra, y pierdes los precios.

Hay un punto intermedio: `typeorm migration:generate` compara entidades con la base y escribe una migración con el SQL de diferencia. Sirve, pero hay que revisarla siempre. En este curso las migraciones se escriben a mano porque hay cosas que los decoradores no expresan, como el índice HNSW de la 5a.6.

### `data-source.ts` y la CLI
La CLI de TypeORM no levanta Nest. Necesita un archivo que exporte un `DataSource`, y por eso existe `data-source.ts`, que reutiliza `opcionesBaseDeDatos`. Fíjate en que lee `process.env.DATABASE_URL` directo: no carga el `.env`, porque ahí no hay `ConfigModule`. Si tu `.env` apunta a otra base, la CLI igual usa la URL por defecto, a menos que exportes la variable en la terminal.

Las clases se importan a mano en vez de usar patrones como `dist/**/*.js`. Un patrón sobre `dist/` no encuentra nada cuando vitest corre desde `src/` con archivos `.ts`, y uno sobre `src/` no sirve en producción.

### Errores típicos
- `Bind for 0.0.0.0:5432 failed: port is already allocated` al hacer `docker compose up`: tienes otro Postgres escuchando. Detenlo o cambia el puerto publicado y la `DATABASE_URL`.
- `database "tienda_test" does not exist`: el volumen se creó antes de montar `init-db.sql`. Usa `docker compose down -v` o `createdb`.
- `Unable to connect to the database. Retrying (n)...` que nunca termina: o la base no está arriba, o una migración falla. Lee el stack.
- `npm run migration:revert` sin `npm run build` antes: la CLI busca `dist/database/data-source.js` y no lo encuentra, o encuentra uno viejo sin la migración nueva.

### Para leer más
- https://docs.nestjs.com/techniques/database
- https://typeorm.io/docs/migrations/executing
- https://typeorm.io/docs/advanced-topics/using-cli
- https://hub.docker.com/_/postgres
