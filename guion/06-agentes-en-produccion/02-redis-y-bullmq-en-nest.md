# 6.2 Redis y BullMQ en Nest

> Módulo 6 · Agentes en producción · 8 min · código: rama `modulo-06`

**Objetivo:** levantar Redis y dejar registradas en Nest las dos colas del módulo.

## Antes de grabar
- Estado de partida: rama `modulo-05b`, sin cambios.
- `docker compose up -d` con el compose del 5b (solo Postgres). Redis se agrega en esta lección.
- `.env` del 5b (con `AI_PROVIDER=mock` basta).
- Abiertos: `docker-compose.yml`, `src/config/env.ts`, `src/app.module.ts` y `src/main.ts`.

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
   - `conexionRedis(url)`: arma `host`, `port`, `username`, `password` (estos dos con `decodeURIComponent`) y `db` a partir de la URL, con `maxRetriesPerRequest: null` y `tls: {}` cuando la URL empieza con `rediss://` (los Redis administrados de las plataformas de deploy suelen exigir TLS).
   - `usarCola(cola, accion)`: corre la acción con un tope de 2 s. Si Redis no responde, lanza `ServiceUnavailableException` (503). La usan la 6.3 y la 6.4.
   - El módulo `@Global()` con `BullModule.forRootAsync` (lee `REDIS_URL` desde `ConfigService`), `BullModule.registerQueue({ name: COLA_VECTORIZACION }, { name: COLA_TAREAS })` y `exports: [BullModule]`.
5. `src/app.module.ts`: importar `ColasModule` justo después de `DatabaseModule`.
6. `src/main.ts`: `app.enableShutdownHooks()` justo después de `NestFactory.create`, con su comentario. Así un Ctrl+C o un `SIGTERM` cierra la app en orden.
7. `test/setup.ts`: agregar `process.env.REDIS_URL = process.env.REDIS_URL_TEST ?? 'redis://localhost:6379/1'`. Así los tests usan la db 1 y nunca tocan las colas de desarrollo. Para eso `conexionRedis` lee la db desde la ruta de la URL.
8. `npm run start:dev`: la app arranca sin errores de conexión.

## Decir sí o sí
- Redis guarda las colas: los jobs sobreviven a un reinicio de la app. BullMQ es la librería que las maneja y `@nestjs/bullmq` la conecta con la inyección de dependencias de Nest.
- BullMQ 6 declara `ioredis` como dependencia opcional (peer), así que hay que instalarlo aparte o la app no arranca. Me pasó al escribir el módulo.
- `maxRetriesPerRequest: null` es obligatorio para los workers: si Redis se cae un rato, el worker espera a que vuelva en vez de botar errores.
- La otra cara: con Redis caído, encolar tampoco falla, espera. Por eso `usarCola` corta a los 2 s y responde 503 en vez de dejar el request colgado.
- El módulo es global: cualquier service puede inyectar una cola con `@InjectQueue(...)` sin importar nada más.
- Desde ahora la app tiene conexiones a Redis y, en la próxima lección, workers con jobs a medias. Con `enableShutdownHooks()`, un Ctrl+C espera a que terminen esos jobs y cierra Redis y Postgres. Sin eso, el proceso muere de golpe.

## Cierre
- `npm run build` compila y `npm run start:dev` arranca sin `ECONNREFUSED`. Si aparece ese error, falta el `docker compose up -d`.
- "Las colas ya están. En la siguiente les damos el primer trabajo: la vectorización del 5b."

## A fondo

### Redis y por qué BullMQ lo usa
Redis es una base de datos en memoria de llave y valor, con estructuras de datos: strings, listas, hashes, sets, sorted sets y streams. Cada comando es atómico. Además, Redis puede ejecutar scripts Lua de forma atómica: mientras corre el script, ningún otro cliente toca los datos.

BullMQ se apoya en eso. Cada cambio de estado de un job (agregarlo, pasarlo a activo, terminarlo, reintentarlo) es un script Lua. Puedes verlos en `node_modules/bullmq/dist/esm/commands/`: `addStandardJob-9.lua`, `moveToActive-11.lua`, `moveToFinished-14.lua`, `moveStalledJobsToWait-9.lua`, etc. Así dos workers nunca toman el mismo job: el paso de `wait` a `active` es un `RPOPLPUSH` dentro de un script.

### Qué guarda BullMQ en Redis
Todas las llaves de una cola empiezan con `bull:<nombre>:`. Para la cola `tareas-agente`:

- `bull:tareas-agente:<id>`: un hash por job. Campos principales: `name` (`conversar`), `data` (el JSON con `pregunta` y `equipo`), `opts` (las opciones del `add`), `timestamp`, `progress`, `returnvalue`, `failedReason`, `processedOn`, `finishedOn`, `atm` (intentos hechos), `ats` (intentos iniciados) y `stc` (veces que quedó "stalled").
- `bull:tareas-agente:<id>:lock`: el lock del worker que lo procesa, con expiración (30 s por defecto).
- `bull:tareas-agente:wait` y `:active`: listas con los ids que esperan y los que se están procesando.
- `:delayed`: sorted set con los jobs que esperan un reintento, ordenados por cuándo vuelven.
- `:completed` y `:failed`: sorted sets ordenados por la hora en que terminaron.
- `:id`: el contador para los ids automáticos (1, 2, 3…).
- `:events`: un stream con los eventos (`added`, `active`, `progress`, `completed`, `failed`…).
- `:meta`, `:marker`, `:stalled` y `:stalled-check`: datos internos del worker.
- En la cola `vectorizacion` aparecen además `:de:<id>` y `:dn:<id>`, las llaves de deduplicación de la 6.3.

Para mirarlo tú mismo con la app de desarrollo:

```bash
docker compose exec redis redis-cli --scan --pattern 'bull:*'
docker compose exec redis redis-cli HGETALL bull:tareas-agente:<id>
```

Los tests usan la db 1 (`redis-cli -n 1`), así que no se mezclan con esto.

### Cómo conecta `@nestjs/bullmq` las piezas
- `BullModule.forRootAsync` guarda la configuración común: aquí, solo la conexión.
- `BullModule.registerQueue({ name: COLA_VECTORIZACION }, { name: COLA_TAREAS })` crea un `Queue` de BullMQ por cola y lo registra como provider. `@InjectQueue(COLA_TAREAS)` lo inyecta. Un `Queue` solo produce: agrega jobs y los consulta.
- Una clase con `@Processor(nombre)` que extiende `WorkerHost` hace que, al arrancar, el `BullExplorer` de `@nestjs/bullmq` cree un `Worker` de BullMQ. Las opciones del decorador (`concurrency`, `maxStalledCount`) se mezclan con las de su cola, que traen la conexión de `forRoot`.
- Al cerrar la app, `BullExplorer.onModuleDestroy` llama a `worker.close()`, que espera los jobs en curso. Después se cierran las colas. Eso pasa con `app.close()` o, gracias a `enableShutdownHooks()`, al recibir Ctrl+C o `SIGTERM` (ver «Apagado ordenado» más abajo).

Cada `Queue` abre su propia conexión a Redis. Cada `Worker` abre además una conexión bloqueante: espera trabajo con un comando bloqueante sobre la llave `:marker`, en vez de preguntar cada cierto tiempo.

### Apagado ordenado
Sin `enableShutdownHooks()`, Nest no escucha señales. Un Ctrl+C (`SIGINT`) o un `SIGTERM` matan el proceso al tiro, sin correr ningún hook de cierre. Un job en `active` queda ahí, con su lock, hasta que otro worker lo declara "stalled" (lo vemos en la 6.5).

Con la llamada, Nest instala un handler para esas señales y corre `app.close()`, en este orden:

1. `onModuleDestroy`: `BullExplorer` hace `worker.close()` en cada worker. El worker deja de tomar jobs nuevos y espera los que tiene en curso.
2. `beforeApplicationShutdown`: aquí no lo usa nadie.
3. El servidor HTTP deja de aceptar conexiones y espera las que están abiertas.
4. `onApplicationShutdown`: se cierran las colas y sus conexiones a Redis, y `@nestjs/typeorm` cierra el pool de Postgres con `dataSource.destroy()`.

Al final, Nest vuelve a mandarse la misma señal y el proceso termina.

Por qué recién ahora y no en el 5a: con solo Postgres, un proceso que muere no deja nada a medias. El sistema operativo cierra los sockets y Postgres deshace cualquier transacción abierta. Con workers sí queda algo: un job `active` en Redis que nadie va a terminar.

Lo probé con un modelo falso que tarda 10 segundos. Con una tarea en `active`, un Ctrl+C esperó a que terminara: la tarea quedó `completed`, sin nada en `bull:tareas-agente:active` y sin conexiones abiertas en Redis ni en Postgres. Sin la llamada, la misma tarea quedó en `active` y terminó `failed` con `job stalled more than allowable limit`.

Tres efectos que conviene saber:
- Un segundo Ctrl+C no corta la espera: Nest lo ignora mientras está cerrando. Para cortar de verdad, `kill -9`, y entonces el job sí queda stalled.
- En modo watch, `nest start --watch` manda `SIGTERM` al proceso y espera a que salga antes de arrancar el nuevo. Guardar un archivo con una tarea corriendo ahora espera a que la tarea termine.
- Mientras los workers terminan (paso 1), el servidor HTTP todavía responde. Se cierra en el paso 3.

`app.close()` corre los mismos hooks aunque no se llame `enableShutdownHooks()`. Por eso los tests, que cierran cada app con `app.close()`, no lo necesitan (ver 6.9). El script `npm run vectorizar` tampoco lo llama: termina con `app.close()`, y si le haces Ctrl+C muere de golpe. El backfill va por lotes, así que volver a correrlo sigue donde quedó.

En Windows, según la documentación de Nest, `SIGINT` funciona pero `SIGTERM` no. No lo probé en Windows.

### `maxRetriesPerRequest: null`
Es una opción de ioredis. Por defecto, si la conexión se cae, ioredis encola los comandos y los reintenta hasta 20 veces por comando; después los rechaza con un error. Con `null` no hay límite: el comando espera hasta que Redis vuelva.

En los workers, BullMQ exige `null`. Si le pasas opciones con otro número, avisa en consola ("BullMQ: WARNING! Your redis options maxRetriesPerRequest must be null…") y lo cambia a `null`, pero solo en la conexión bloqueante. La conexión principal del worker, la que marca los jobs como terminados, se queda con tu número. Lo ves en `node_modules/bullmq/dist/cjs/classes/redis-connection.js` y lo comprobé con un worker de prueba. Si le pasas una instancia de ioredis con otro valor, lanza un error.

### Con Redis caído, encolar espera: `usarCola`
`conexionRedis` también aplica `null` a los `Queue`, que son productores. Con Redis caído, un `cola.add()` no falla: espera a que Redis vuelva. Sin un tope, `POST /asistente/tareas` quedaría colgado, y el listener del `PATCH` de productos no terminaría nunca.

La guía de BullMQ recomienda otra configuración para los productores: `enableOfflineQueue: false` o un `maxRetriesPerRequest` bajo, para que el error llegue al tiro. Con `@nestjs/bullmq` 12 no se puede separar así. El `BullExplorer` crea cada worker con la conexión de su cola (`queueRef.opts.connection`), así que lo que le pongas al productor también lo recibe el worker. La única salida sería pasar `connection` en `@Processor`, pero el decorador se evalúa al importar el archivo, antes de que `ConfigModule` lea el `.env`.

Por eso el tope va en el código que usa la cola, en `colas.module.ts`:

```ts
const ESPERA_REDIS_MS = 2_000;
const REDIS_NO_RESPONDE = 'Las colas no están disponibles: Redis no responde. Intenta en unos segundos.';

// Usa la cola (encolar, leer un job) sin dejar el request colgado si Redis no está.
// La conexión es una sola: cada worker hereda la de su cola y necesita maxRetriesPerRequest: null.
// Con eso, si Redis está caído, cola.add() espera a que vuelva. Aquí, 2 s como máximo y luego 503.
export async function usarCola<T>(cola: Queue, accion: () => Promise<T>): Promise<T> {
  let plazo: NodeJS.Timeout | undefined;
  const tiempoAgotado = new Promise<never>((_, rechazar) => {
    plazo = setTimeout(() => rechazar(new ServiceUnavailableException(REDIS_NO_RESPONDE)), ESPERA_REDIS_MS);
  });
  try {
    // Si Redis no conectó desde el arranque, la acción ni se intenta.
    await Promise.race([cola.waitUntilReady(), tiempoAgotado]);
    // Si se cayó después, el comando queda esperando en ioredis y puede completarse cuando vuelva.
    return await Promise.race([accion(), tiempoAgotado]);
  } finally {
    clearTimeout(plazo);
  }
}
```

Son dos carreras (`Promise.race`) contra el mismo temporizador de 2 s:
- La primera espera `cola.waitUntilReady()`. Si Redis no estaba al arrancar, la conexión nunca queda lista y la acción ni se intenta: el job no aparece más tarde.
- La segunda corre la acción. Si Redis se cayó después de conectar, ioredis guarda el comando en su cola offline y lo manda cuando Redis vuelve. El request ya respondió 503, pero el job puede quedar encolado igual. En una tarea del asistente, eso significa que puede correr aunque el cliente vio el error.

BullMQ trae la opción `skipWaitingForReady` para no esperar la conexión. La probé y no sirve aquí: si Redis no estaba al arrancar, la cola queda rota aunque Redis vuelva después.

Lo usan `TareasService.crear()` y `estado()` (6.4) y `alCambiarTexto` (6.3). El test `test/redis-caido.spec.ts` (6.9) lo prueba con `REDIS_URL=redis://localhost:6399`, un puerto donde no hay nada.

### `conexionRedis` y la URL
`new URL('rediss://default:clave@host:6380/2')` entrega `protocol: 'rediss:'`, `hostname`, `port`, `username`, `password` y `pathname: '/2'`. De ahí sale la db (`2`) y el `tls: {}`. Un objeto `tls` vacío activa TLS con las opciones por defecto de Node, que verifican el certificado.

Una trampa: `URL` deja el usuario y la clave codificados. Con `redis://default:p%40ss@host`, `u.password` es `p%40ss`, no `p@ss`. Si se pasara tal cual, un Redis administrado con una clave con caracteres especiales respondería `WRONGPASS`. Por eso `conexionRedis` los decodifica:

```ts
// URL deja usuario y clave codificados (p%40ss); Redis espera el texto real (p@ss).
username: decodeURIComponent(u.username) || undefined,
password: decodeURIComponent(u.password) || undefined,
```

Es lo mismo que hace el parser propio de ioredis cuando le pasas la URL como texto. Lo cubre `test/conexion-redis.spec.ts`, con una clave que lleva `@` y `%` codificados (`%40` y `%25`).

### Por qué Redis y no otra cosa
- Una tabla de Postgres como cola (`SELECT … FOR UPDATE SKIP LOCKED`) evita un servicio más. A cambio, tú escribes reintentos, backoff, locks y limpieza. BullMQ 6 trae además un backend para Postgres (`pg` es dependencia opcional), pero el curso no lo usa y no lo probé.
- Un servicio administrado (SQS, Pub/Sub) escala solo, pero agrega dependencia de nube y otra API.
- Redis con BullMQ es el estándar en el mundo Node y tiene integración oficial con Nest.

### Errores típicos
- `ECONNREFUSED 127.0.0.1:6379` al arrancar: Redis no está arriba. `docker compose up -d`.
- `503` con `Las colas no están disponibles: Redis no responde`: Redis se cayó o `REDIS_URL` apunta a otro lado. Es `usarCola` cortando a los 2 s.
- Un error de módulo no encontrado para `ioredis`: falta instalarlo. Es dependencia peer opcional de BullMQ 6.
- `IMPORTANT! Eviction policy is allkeys-lru. It should be "noeviction"`: lo imprime BullMQ al conectarse a un Redis que puede borrar llaves cuando se llena la memoria. Con eso se pueden perder jobs. En un Redis administrado, cambia `maxmemory-policy` a `noeviction`.
- Jobs que desaparecen al recrear el contenedor: el compose del curso no le define volumen ni activa AOF a Redis. En desarrollo no importa; en producción, revisa la persistencia de tu proveedor.

### Para leer más
- https://docs.bullmq.io/guide/connections
- https://docs.bullmq.io/guide/going-to-production
- https://docs.bullmq.io/patterns/failing-fast-when-redis-is-down
- https://docs.nestjs.com/techniques/queues
- https://docs.nestjs.com/fundamentals/lifecycle-events
