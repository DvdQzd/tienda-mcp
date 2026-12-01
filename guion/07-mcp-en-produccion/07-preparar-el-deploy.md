# 7.7 Preparar el deploy

> Módulo 7 · MCP en producción · 12 min · código: rama `modulo-07`

**Objetivo:** dejar la app lista para una plataforma: proxy, apagado ordenado, `GET /salud`, store de OAuth en Postgres y una imagen Docker.

## Antes de grabar
- Código como quedó al final de 7.6, `docker compose up -d`, app corriendo.
- Docker con el daemon andando (para el paso 7). **Verificar antes:** el build y el `docker run` no se han probado con Docker real.
- Abiertos: `src/configurar-app.ts`, `test/helpers.ts`, `src/mcp/mcp.module.ts`, `src/config/env.ts` y `src/app.module.ts`.

## En pantalla
1. `src/configurar-app.ts`: `set('trust proxy', 1)` y `enableShutdownHooks()` detrás de la opción `{ shutdownHooks = true } = {}`. En `test/helpers.ts`: `configurarApp(app, { shutdownHooks: false })`.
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
- `enableShutdownHooks()`: en cada deploy la plataforma manda SIGTERM, y la app cierra Postgres, Redis y los workers en orden. En los tests se apaga para no sumar listeners al proceso en cada app.
- Con el store en memoria, cada reinicio borra los clientes registrados y los usuarios tienen que volver a conectar (a más tardar cuando vence su access token). En producción, `OAUTH_STORE=postgres`.
- Las tablas de nuestra app las crean las migraciones al arrancar. Las de OAuth (`rekog_mcp_auth_*`) no: las crea `synchronize` de TypeORM en una conexión aparte, con prefijo propio, sin tocar las nuestras.
- El `.env` no entra a la imagen (`.dockerignore`): en producción las variables se configuran en la plataforma. Usa una OAuth App de GitHub por entorno (local y producción), cada una con su callback `{PUBLIC_URL}/callback`.

## Cierre
- `npx tsc --noEmit` sin errores, `curl localhost:3000/salud` devuelve `{"estado":"ok","postgres":"ok","redis":"ok"}` y la imagen se construye. En la próxima lección la desplegamos y la conectamos a Claude.
