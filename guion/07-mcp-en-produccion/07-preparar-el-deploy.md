# 7.7 Preparar el deploy

> Módulo 7 · MCP en producción · 12 min · código: rama `modulo-07`

**Objetivo:** dejar la app lista para una plataforma: proxy, apagado ordenado, `GET /salud`, store de OAuth en Postgres y una imagen Docker.

## Antes de grabar
- Código como quedó al final de 7.6, `docker compose up -d`, app corriendo.
- Docker con el daemon andando (para el paso 7). **Verificar antes:** el build y el `docker run` no se han probado con Docker real.
- Abiertos: `src/configurar-app.ts`, `test/helpers.ts`, `src/mcp/mcp.module.ts`, `src/config/env.ts` y `src/app.module.ts`.

## En pantalla
1. `src/configurar-app.ts`: `set('trust proxy', 1)` y `enableShutdownHooks()` detrás de la opción `{ shutdownHooks = true } = {}`. La llamada sale de `main.ts` (estaba ahí desde la 6.2). En `test/helpers.ts`: `configurarApp(app, { shutdownHooks: false })`.
2. Crear `src/salud/salud.controller.ts` y `salud.module.ts`, y sumar `SaludModule` a `AppModule`. El controlador hace `SELECT 1` en Postgres y lee la cola `tareas-agente` en Redis, los dos en paralelo y cada uno con `conTimeout()` (3 segundos, con `Promise.race`); si alguno falla o no responde a tiempo, `ServiceUnavailableException` (503).
3. Probar:
   ```bash
   curl -s localhost:3000/salud          # {"estado":"ok","postgres":"ok","redis":"ok"}
   docker compose stop db
   curl -si localhost:3000/salud | head -1   # HTTP/1.1 503 → {"postgres":"caído","redis":"ok"}
   docker compose start db
   ```
   Lo mismo con `docker compose stop redis`: a los 3 segundos, `503` con `"redis":"caído"`. Sin el timeout se quedaría esperando para siempre, porque BullMQ reintenta la conexión sin parar. `docker compose start redis` al terminar.
4. `src/config/env.ts`: `OAUTH_STORE: z.enum(['memoria', 'postgres']).default('memoria')` y `export` de `DATABASE_URL_DEV`. En `src/mcp/mcp.module.ts`, `storeConfiguration` según `OAUTH_STORE`: `{ type: 'typeorm', options: { type: 'postgres', url, synchronize: true } }` o `{ type: 'memory' }`. Sumar `OAUTH_STORE` a `.env.example`.
5. `OAUTH_STORE=postgres` en `.env`, reiniciar y mostrar en `psql` (o en el cliente de base de datos) las tablas `rekog_mcp_auth_*`.
6. `Dockerfile`, de arriba abajo: etapa `build` con `npm ci`, `npm run build` y `npm prune --omit=dev`; etapa final con `NODE_ENV=production`, solo `node_modules`, `dist`, `package.json` y `docs/` (las políticas se indexan desde ahí), `USER node`, `HEALTHCHECK` contra `/salud` y `CMD ["node", "dist/main.js"]`. Después `.dockerignore`: fuera `node_modules`, `dist`, `coverage`, `.env`, `.git` y `test`.
7. Build y prueba local:
   ```bash
   docker build -t tienda-mcp .
   docker run --rm -p 3000:3000 --env-file .env \
     -e DATABASE_URL=postgres://postgres:postgres@host.docker.internal:5432/tienda \
     -e REDIS_URL=redis://host.docker.internal:6379 \
     tienda-mcp
   # en Linux, agregar: --add-host=host.docker.internal:host-gateway
   ```
   En otra terminal, `docker ps`: a los ~30 segundos el contenedor aparece `(healthy)`.

## Decir sí o sí
- Dentro del contenedor, `localhost` es el contenedor. Por eso `DATABASE_URL` y `REDIS_URL` del `.env` local no sirven tal cual y se reemplazan con `-e`.
- Detrás del proxy de la plataforma, la app recibe la conexión desde el proxy y por http. `trust proxy` hace que Express use `X-Forwarded-For` y `X-Forwarded-Proto`: `req.ip` es la IP del cliente y `req.protocol` es `https`. El límite por IP del módulo 8 depende de esto.
- Las URL del login no salen del request: salen de `PUBLIC_URL`, que en producción tiene que ser la URL pública con `https`. Con `https` las cookies del login se marcan `Secure` (y con `NODE_ENV=production`, como en la imagen, siempre).
- `/salud` es para la plataforma: si responde 503, no le manda tráfico a esa instancia. Tiene que responder siempre y rápido: un health check que se queda colgado es peor que uno que dice «caído». En la mayoría de las plataformas la ruta del health check se configura en su panel; el `HEALTHCHECK` del Dockerfile lo usa Docker.
- `enableShutdownHooks()`: en cada deploy la plataforma manda SIGTERM, y la app cierra Postgres, Redis y los workers en orden. Ya estaba en `main.ts` desde la 6.2; pasa a `configurarApp()` para que los tests la puedan apagar. En los tests se apaga para no sumar listeners al proceso en cada app.
- Con el store en memoria, cada reinicio borra los clientes registrados y los usuarios tienen que volver a conectar (a más tardar cuando vence su access token). En producción, `OAUTH_STORE=postgres`.
- Las tablas de nuestra app las crean las migraciones al arrancar. Las de OAuth (`rekog_mcp_auth_*`) no: las crea `synchronize` de TypeORM en una conexión aparte, con prefijo propio, sin tocar las nuestras.
- El `.env` no entra a la imagen (`.dockerignore`): en producción las variables se configuran en la plataforma. Usa una OAuth App de GitHub por entorno (local y producción), cada una con su callback `{PUBLIC_URL}/callback`.

## Cierre
- `npx tsc --noEmit` sin errores, `curl localhost:3000/salud` devuelve `{"estado":"ok","postgres":"ok","redis":"ok"}` y la imagen se construye. En la próxima lección la desplegamos y la conectamos a Claude.

## A fondo

### trust proxy: a quién le crees los headers
En una plataforma, el request de Claude llega por `https` al proxy de la plataforma, y el proxy abre otra conexión, por http, hacia tu contenedor. Sin `trust proxy`, Express ve la IP del proxy en `req.ip` y `http` en `req.protocol`. El proxy agrega `X-Forwarded-For` (la IP original) y `X-Forwarded-Proto` (`https`).

`set('trust proxy', 1)` le dice a Express: «confía en un salto». `req.ip` sale del último valor de `X-Forwarded-For`, el que puso el proxy. El número importa: si la app quedara expuesta sin proxy, cualquiera podría mandar un `X-Forwarded-For` inventado y Express lo creería. La guía de Express advierte justo eso: no debe haber caminos con menos saltos que el número configurado.

Lo que **no** depende de esto: las URL de OAuth. La metadata, la callback y el `iss` salen de `PUBLIC_URL`, no del request. Por eso `PUBLIC_URL` tiene que ser exactamente la URL pública con `https` y sin `/` final (`registrar()` igual quita una barra final).

### Apagado ordenado y el PID 1
En cada deploy, la plataforma manda SIGTERM al contenedor viejo y, si no termina en un plazo, SIGKILL. `docker stop` hace lo mismo, con 10 segundos de plazo por defecto. `enableShutdownHooks()` hace que Nest escuche esas señales y llame a los hooks de cierre: TypeORM cierra el pool de Postgres y BullMQ cierra workers y conexiones de Redis. Un job a medio procesar termina en vez de cortarse.

El Dockerfile usa `CMD ["node", "dist/main.js"]` (forma exec), así Node es el proceso 1 y recibe la señal directo. En Linux, el proceso 1 no tiene la acción por defecto de las señales: sin un handler, ignora SIGTERM y `docker stop` espera hasta matarlo. Los hooks de Nest instalan ese handler.

En los tests va apagado porque cada `crearApp()` sumaría listeners al mismo proceso de Vitest, y Node avisa con `MaxListenersExceededWarning` cuando pasan de 10.

### /salud por dentro
`conTimeout()` corre una carrera (`Promise.race`) entre la consulta y un temporizador de 3 segundos. La consulta se transforma en `'ok'` o `'caído'` y nunca rechaza. El temporizador lleva `.unref()`, para que no mantenga vivo el proceso si es lo único pendiente.

Por qué Redis necesita el tope: BullMQ exige `maxRetriesPerRequest: null` en ioredis. Con Redis caído, los comandos quedan en cola esperando la reconexión, sin fallar nunca. Postgres, en cambio, falla rápido con `ECONNREFUSED`.

`ServiceUnavailableException(estado)` con un objeto responde ese objeto como body: `503 {"postgres":"caído","redis":"ok"}`.

### HEALTHCHECK de Docker
Docker corre el comando cada 30 segundos (`--interval=30s`), con 5 segundos de límite (`--timeout=5s`). La primera revisión ocurre un intervalo después de arrancar, por eso `(healthy)` tarda unos 30 segundos. Tras 3 fallos seguidos (el valor por defecto de `--retries`) el contenedor pasa a `(unhealthy)`. `wget` de Alpine (BusyBox) termina con código distinto de 0 ante un 503, y eso cuenta como fallo. Ojo: Docker solo marca el estado; reiniciar o sacar tráfico lo hace la plataforma o el orquestador.

### El store de OAuth en Postgres
Con `{ type: 'typeorm', options }`, la librería abre una conexión de TypeORM propia, llamada `@rekog/mcp-nest-auth:oauth`, con cuatro entidades: `rekog_mcp_auth_clients`, `rekog_mcp_auth_authorization_codes`, `rekog_mcp_auth_sessions` y `rekog_mcp_auth_user_profiles`. `synchronize: true` crea o ajusta esas cuatro tablas al arrancar, comparando con las entidades. No usa la tabla de migraciones de nuestra app.

Qué se guarda y qué no:
- **Se guarda:** clientes registrados, códigos de autorización, sesiones de login y perfiles de usuario (con el JSON crudo de GitHub en la columna `raw`).
- **No se guarda:** los tokens (son JWT sin estado, se validan con el secreto) y las aprobaciones de consentimiento (viven en memoria del proceso).

Con memoria y dos instancias, el login falla: la sesión se crea en la instancia que atendió `/authorize` y el `/callback` puede caer en la otra. Con Postgres las dos ven lo mismo.

La documentación de Claude advierte que con registro dinámico Claude registra un cliente nuevo en cada conexión desde cero. La tabla de clientes crece; para una tienda no es un problema, pero conviene saberlo.

### La imagen en dos etapas
La etapa `build` instala todo (`npm ci`, que respeta el `package-lock.json` al pie de la letra), compila con `npm run build` y borra las dependencias de desarrollo con `npm prune --omit=dev`. La etapa final copia solo `node_modules`, `dist`, `package.json` y `docs/`. TypeScript, Vitest y el CLI de Nest no llegan a producción. `USER node` evita correr como root: si alguien explota la app, no tiene root dentro del contenedor.

Las migraciones corren al arrancar (`migrationsRun: true` en `opciones.ts`), así que la imagen no necesita un paso aparte.

### Errores típicos
- **El contenedor no llega a Postgres**: dejaste `localhost` en `DATABASE_URL`. Dentro del contenedor es el propio contenedor.
- **Secretos con comillas**: `--env-file` de Docker no interpreta comillas como dotenv. `JWT_SECRET="abc…"` llega con las comillas incluidas.
- **`400 Missing OAuth session` en producción**: la cookie se marcó `Secure` (por `NODE_ENV=production`) y el sitio se está sirviendo por http en un dominio que no es localhost. El navegador la descarta.
- **Todos tienen que reconectar después de cada deploy**: quedó `OAUTH_STORE=memoria`.

### Para leer más
- https://expressjs.com/en/guide/behind-proxies.html
- https://docs.docker.com/reference/dockerfile/#healthcheck
- https://docs.nestjs.com/fundamentals/lifecycle-events
- https://github.com/rekog-labs/MCP-Nest/blob/main/docs/built-in-authorization-server.md
