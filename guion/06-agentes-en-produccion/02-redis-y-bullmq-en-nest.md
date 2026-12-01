# 6.2 Redis y BullMQ en Nest

> Módulo 6 · Agentes en producción · 8 min · código: rama `modulo-06`

**Objetivo:** levantar Redis y dejar registradas en Nest las dos colas del módulo.

## Antes de grabar
- Estado de partida: rama `modulo-05b`, sin cambios.
- `docker compose up -d` con el compose del 5b (solo Postgres). Redis se agrega en esta lección.
- `.env` del 5b (con `AI_PROVIDER=mock` basta).
- Abiertos: `docker-compose.yml`, `src/config/env.ts` y `src/app.module.ts`.

## En pantalla
1. `docker-compose.yml`: agregar el servicio `redis` (`image: redis:7-alpine`, puerto `'6379:6379'`). Correr `docker compose up -d` y comprobar:
   ```bash
   docker compose exec redis redis-cli ping   # → PONG
   ```
2. Instalar las dependencias:
   ```bash
   npm i @nestjs/bullmq bullmq ioredis
   ```
3. `src/config/env.ts`: agregar `REDIS_URL: z.string().url().default('redis://localhost:6379')`. Agregarla también a `.env.example`.
4. Crear `src/colas/colas.module.ts`:
   - Las constantes `COLA_VECTORIZACION = 'vectorizacion'` y `COLA_TAREAS = 'tareas-agente'`.
   - `conexionRedis(url)`: arma `host`, `port`, `username`, `password` y `db` a partir de la URL, con `maxRetriesPerRequest: null` y `tls: {}` cuando la URL empieza con `rediss://` (los Redis administrados de las plataformas de deploy suelen exigir TLS).
   - El módulo `@Global()` con `BullModule.forRootAsync` (lee `REDIS_URL` desde `ConfigService`), `BullModule.registerQueue({ name: COLA_VECTORIZACION }, { name: COLA_TAREAS })` y `exports: [BullModule]`.
5. `src/app.module.ts`: importar `ColasModule` justo después de `DatabaseModule`.
6. `test/setup.ts`: agregar `process.env.REDIS_URL = process.env.REDIS_URL_TEST ?? 'redis://localhost:6379/1'`. Así los tests usan la db 1 y nunca tocan las colas de desarrollo. Para eso `conexionRedis` lee la db desde la ruta de la URL.
7. `npm run start:dev`: la app arranca sin errores de conexión.

## Decir sí o sí
- Redis guarda las colas: los jobs sobreviven a un reinicio de la app. BullMQ es la librería que las maneja y `@nestjs/bullmq` la conecta con la inyección de dependencias de Nest.
- BullMQ 6 declara `ioredis` como dependencia opcional (peer), así que hay que instalarlo aparte o la app no arranca. Me pasó al escribir el módulo.
- `maxRetriesPerRequest: null` es obligatorio para los workers: si Redis se cae un rato, el worker espera a que vuelva en vez de botar errores.
- El módulo es global: cualquier service puede inyectar una cola con `@InjectQueue(...)` sin importar nada más.

## Cierre
- `npm run build` compila y `npm run start:dev` arranca sin `ECONNREFUSED`. Si aparece ese error, falta el `docker compose up -d`.
- "Las colas ya están. En la siguiente les damos el primer trabajo: la vectorización del 5b."
