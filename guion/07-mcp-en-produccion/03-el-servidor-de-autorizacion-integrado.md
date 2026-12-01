# 7.3 El servidor de autorización integrado

> Módulo 7 · MCP en producción · 12 min · código: rama `modulo-07`

**Objetivo:** que la app publique el login con GitHub (metadata, registro, `/authorize`, `/callback` y `/token`) usando `McpAuthModule`.

## Antes de grabar
- Rama `modulo-06`, `docker compose up -d`, `.env` con `AI_PROVIDER=mock`.
- Sesión iniciada en GitHub con la cuenta que va a salir en pantalla.
- Abiertos: `src/config/env.ts`, `src/app.module.ts`, `src/main.ts`, `.env` y `.env.example`.

## En pantalla
1. GitHub → Settings → Developer settings → OAuth Apps → **New OAuth App**. Nombre `tienda-mcp (local)`, Homepage URL `http://localhost:3000`, **Authorization callback URL `http://localhost:3000/callback`**. Registrar, copiar el Client ID y apretar «Generate a new client secret» (el secreto se muestra una sola vez).
2. Terminal:
   ```bash
   npm i @rekog/mcp-nest-auth @nestjs/jwt @nestjs/passport cookie-parser
   npm i -D @types/cookie-parser
   openssl rand -hex 32   # → JWT_SECRET
   ```
3. `.env`: `PUBLIC_URL=http://localhost:3000`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` y `JWT_SECRET`. En `.env.example`, el mismo bloque sin valores y con el comentario de la callback URL.
4. `src/config/env.ts`: `PUBLIC_URL` (URL, por defecto `http://localhost:3000`), `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` y `JWT_SECRET` opcionales, y el `superRefine`: con `GITHUB_CLIENT_ID` hay que definir el secreto y un `JWT_SECRET` de al menos 32 caracteres. Demo: borrar el secreto del `.env` y arrancar con `npm run start:dev` en una terminal sin variables exportadas → la app no arranca y dice «Con GITHUB_CLIENT_ID tienes que definir GITHUB_CLIENT_SECRET» (el mensaje de Zod: `registrar()`, paso 5, no monta OAuth con credenciales incompletas, así que no se adelanta el error en inglés de la librería). Volver a ponerlo.
5. Crear `src/mcp/mcp.module.ts` con `McpModule.registrar()`. Por ahora solo la parte de auth (el transporte se muda aquí en 7.4, y el store en Postgres llega en 7.7):
   ```ts
   // McpAuthModule solo tiene forRoot síncrono: se arma al importar AppModule, ANTES de que
   // ConfigModule cargue el .env. Por eso cargamos el .env aquí mismo (no pisa lo que ya exista).
   if (existsSync('.env')) process.loadEnvFile('.env');
   const env = process.env;
   // …
   McpAuthModule.forRoot({
     provider: GitHubOAuthProvider,
     clientId: env.GITHUB_CLIENT_ID!,
     clientSecret: env.GITHUB_CLIENT_SECRET!,
     jwtSecret: env.JWT_SECRET!,
     serverUrl: urlPublica,
     resource: `${urlPublica}/mcp`, // los tokens solo sirven para este servidor
     cookieSecure: urlPublica.startsWith('https://'),
     consent: { enabled: true }, // pantalla que muestra qué cliente pide acceso y a qué dominio vuelve
     storeConfiguration: { type: 'memory' }, // en 7.7 se elige con OAUTH_STORE
   })
   ```
   Solo se importa con las credenciales completas: `authActiva` exige `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` y un `JWT_SECRET` de al menos 32 caracteres. Si falta algo, no se monta y el error lo da `env.ts`, en español y diciendo qué falta (la librería valida lo mismo, pero en inglés y antes). Mostrar que `registrar()` carga el `.env` con `process.loadEnvFile`, lee `process.env` y repite el default de `PUBLIC_URL`.
6. `src/app.module.ts`: `McpModule.registrar()` justo después de `ConfigModule.forRoot()`, con el comentario `// MCP y OAuth. Carga el .env por su cuenta (ver mcp.module.ts): ConfigModule lo carga de forma asíncrona.` La constante `mcp` sigue ahí hasta la próxima lección.
7. `src/main.ts`: `app.use(cookieParser())` antes de `startAllMicroservices()`, y el log nuevo con `PUBLIC_URL` y «(OAuth con GitHub)» o «(sin autenticación: solo para desarrollo)».
8. `npm run start:dev`. En el log aparecen las rutas nuevas: `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/register`, `/authorize`, `/callback`, `POST /consent` (la pantalla de consentimiento) y `/token`.
9. Recorrido con `curl`:
   ```bash
   curl -s localhost:3000/.well-known/oauth-protected-resource | jq
   # resource: http://localhost:3000/mcp · authorization_servers: [http://localhost:3000]
   curl -s localhost:3000/.well-known/oauth-authorization-server | jq
   # registration_endpoint: http://localhost:3000/register · code_challenge_methods_supported: [S256]
   curl -s -X POST localhost:3000/register -H 'content-type: application/json' \
     -d '{"client_name":"Prueba","redirect_uris":["http://localhost:9999/cb"],"token_endpoint_auth_method":"none"}' | jq
   # 201 con un client_id
   ```
10. Login en el navegador, con el `client_id` del paso anterior y el `code_challenge` del ejemplo de la RFC de PKCE (el mismo del test de 7.9):
    ```
    http://localhost:3000/authorize?response_type=code&client_id=<CLIENT_ID>&redirect_uri=http://localhost:9999/cb&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256&state=abc
    ```
    La primera vez, GitHub muestra la pantalla de autorización de `tienda-mcp (local)`. Al aceptar, aparece la pantalla de consentimiento de nuestro propio servidor: el nombre del cliente («Prueba») y el dominio al que va a volver (`localhost:9999`). Al aprobar, el navegador termina en `http://localhost:9999/cb?code=…&state=abc&iss=http%3A%2F%2Flocalhost%3A3000` (`iss` dice qué servidor emitió el código; la página no carga porque nadie escucha ahí; lo que importa es el `code` en la barra de direcciones).
11. Canjear el código (antes de 10 minutos):
    ```bash
    curl -s -X POST localhost:3000/token \
      -d grant_type=authorization_code -d code=<CODE> -d client_id=<CLIENT_ID> \
      -d redirect_uri=http://localhost:9999/cb \
      -d code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk | jq
    ```
    Sale `access_token` (y `refresh_token`). Guardarlo en `TOKEN=…`: se usa en 7.4. Para mostrar el contenido sin pegarlo en ningún sitio web:
    ```bash
    node -e "console.log(JSON.parse(Buffer.from(process.argv[1].split('.')[1], 'base64url')))" "$TOKEN"
    # aud: 'http://localhost:3000/mcp', iss: 'http://localhost:3000', type: 'access', user_data: { username: … }
    ```

## Decir sí o sí
- La OAuth App es de la tienda, no del usuario. Su callback URL tiene que ser exactamente `{PUBLIC_URL}/callback`, y GitHub acepta una por app: en producción se crea otra (7.8).
- `McpAuthModule` solo tiene `forRoot` síncrono: las opciones se arman al importar `AppModule`, antes de que exista `ConfigService` y antes de que `ConfigModule` termine de cargar el `.env` (lo hace de forma asíncrona). Por eso `registrar()` carga el `.env` él mismo con `process.loadEnvFile`, lee `process.env` directamente y repite el default de `PUBLIC_URL`. `loadEnvFile` no pisa variables que ya existen: la terminal, Docker o la plataforma siguen mandando. Sin esa línea, las credenciales del `.env` no se leen y MCP queda sin autenticación aunque el `.env` las tenga.
- La pantalla de consentimiento importa: sin ella, alguien podría registrar un cliente con su propio `redirect_uri` y mandarle el link de login a alguien del equipo que ya autorizó la app en GitHub. GitHub no volvería a preguntar y el token terminaría en el servidor del atacante. Con la pantalla, la persona ve a qué dominio vuelve antes de aprobar.
- Sin `GITHUB_CLIENT_ID`, MCP queda abierto, solo para desarrollo local, y el log lo dice al arrancar.
- `cookie-parser` no es opcional: el login guarda su estado en las cookies `oauth_session` y `oauth_state`, y si falta la librería no deja arrancar la app.
- El login lo hace GitHub: la app nunca ve una contraseña. El token que entregamos lo firma nuestro servidor con `JWT_SECRET`. Si cambias el secreto, todos los tokens dejan de servir.
- Ojo: `/mcp` sigue abierto. Ya publicamos el login, pero nadie lo exige todavía.

## Cierre
- `npx tsc --noEmit` sin errores y `curl -s localhost:3000/.well-known/oauth-protected-resource` devuelve el JSON del paso 9 (si da 404, la app arrancó sin OAuth). En la próxima lección hacemos que `/mcp` exija el token.
