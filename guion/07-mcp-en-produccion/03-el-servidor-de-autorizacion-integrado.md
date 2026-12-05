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
- La OAuth App es de la tienda, no del usuario. Su callback URL tiene que ser exactamente `{PUBLIC_URL}/callback`. En producción se crea otra app (7.8), con su propia callback y su propio secreto.
- `McpAuthModule` solo tiene `forRoot` síncrono: las opciones se arman al importar `AppModule`, antes de que exista `ConfigService` y antes de que `ConfigModule` termine de cargar el `.env` (lo hace de forma asíncrona). Por eso `registrar()` carga el `.env` él mismo con `process.loadEnvFile`, lee `process.env` directamente y repite el default de `PUBLIC_URL`. `loadEnvFile` no pisa variables que ya existen: la terminal, Docker o la plataforma siguen mandando. Sin esa línea, las credenciales del `.env` no se leen y MCP queda sin autenticación aunque el `.env` las tenga.
- La pantalla de consentimiento importa: sin ella, alguien podría registrar un cliente con su propio `redirect_uri` y mandarle el link de login a alguien del equipo que ya autorizó la app en GitHub. GitHub no volvería a preguntar y el token terminaría en el servidor del atacante. Con la pantalla, la persona ve a qué dominio vuelve antes de aprobar.
- Sin `GITHUB_CLIENT_ID`, MCP queda abierto, solo para desarrollo local, y el log lo dice al arrancar.
- `cookie-parser` no es opcional: el login guarda su estado en las cookies `oauth_session` y `oauth_state`, y si falta la librería no deja arrancar la app.
- El login lo hace GitHub: la app nunca ve una contraseña. El token que entregamos lo firma nuestro servidor con `JWT_SECRET`. Si cambias el secreto, todos los tokens dejan de servir.
- Ojo: `/mcp` sigue abierto. Ya publicamos el login, pero nadie lo exige todavía.

## Cierre
- `npx tsc --noEmit` sin errores y `curl -s localhost:3000/.well-known/oauth-protected-resource` devuelve el JSON del paso 9 (si da 404, la app arrancó sin OAuth). En la próxima lección hacemos que `/mcp` exija el token.

## A fondo

### La OAuth App de GitHub
La OAuth App le da a la tienda un `GITHUB_CLIENT_ID` y un `GITHUB_CLIENT_SECRET`. El ID es público: viaja en la URL de login de GitHub. El secreto solo lo usa el servidor, en el canje del código de GitHub por un token de GitHub, de servidor a servidor.

`GitHubOAuthProvider` declara `scope: ['user:email']`, pero en la versión 2.1.0 ese valor no se usa en ninguna parte: la redirección a GitHub sale sin `scope` (lo revisé en el código de la librería). Sin scope, GitHub da acceso de solo lectura a la información pública. No hay acceso a repositorios, y el correo llega solo si es público en el perfil. No nos afecta, porque el rol usa `username`; cómo pedir el correo y qué cuesta: [«Limitaciones conocidas de la librería»](README.md#limitaciones-conocidas-de-la-librería), punto 1.

GitHub hoy permite hasta 10 callback URLs por OAuth App. Igual conviene una app por entorno: el secreto de producción no queda en tu `.env`, y la pantalla de GitHub muestra el nombre correcto (`tienda-mcp (local)` o el de producción). Ojo con la coincidencia por comodín (wildcard): GitHub la deja activada en apps antiguas con una sola callback, y recomienda apagarla si no la necesitas.

### Qué monta McpAuthModule.forRoot
- Un controlador con `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `POST /register`, `GET /authorize`, `GET /callback`, `POST /consent` (solo con consentimiento activo) y `POST /token`.
- `JwtTokenService` (firma y valida los tokens), `ClientService` (registro), `ConsentService`, `McpAuthJwtGuard` y `OAuthStrategyService`, que registra la estrategia de Passport para GitHub (`passport-github`).
- `CookieParserCheckService`, que revisa al arrancar que `cookie-parser` esté montado.
- El store: `MemoryStore` con `{ type: 'memory' }`, o uno de TypeORM (7.7).

Valores por defecto que no cambiamos (en `DEFAULT_OPTIONS` de la librería): access token de 1 día, refresh token de 30 días, sesión de login y código de autorización de 10 minutos, `requirePkce: true` y `scopeValidation: 'strict'`.

### Las opciones que sí pasamos
- **`serverUrl`**: base de todas las URL publicadas y de la callback de GitHub. También es el emisor (`iss`) de los tokens, porque `jwtIssuer` toma ese valor por defecto. Si alguien pasara un `jwtIssuer` distinto, la librería no arranca: un cliente no puede usar metadata cuyo `issuer` no calza con la URL donde la pidió.
- **`resource`**: `{PUBLIC_URL}/mcp`. Va en la metadata y en el `aud` de cada token.
- **`cookieSecure`**: la librería usa `cookieSecure || NODE_ENV === 'production'`.
- **`consent: { enabled: true }`**: viene apagado por defecto.

### Por qué registrar() carga el .env
En `@nestjs/config` 12.1.1, `ConfigModule.forRoot` es `static async forRoot()`: devuelve una promesa y lee el `.env` de forma asíncrona. El arreglo `imports` de `@Module` se evalúa cuando se importa `app.module.ts`, así que `McpModule.registrar()` corre antes de que ese `.env` llegue a `process.env`. `McpAuthModule` solo tiene `forRoot` síncrono, sin `forRootAsync`, así que no hay cómo esperar a `ConfigService`.

`process.loadEnvFile('.env')` (Node 22) lee el archivo de forma síncrona y no pisa variables que ya existen. Se puede comprobar con `FOO=terminal node -e "process.loadEnvFile('.env'); console.log(process.env.FOO)"`: imprime `terminal` aunque el `.env` diga otra cosa.

Por la misma razón el `package.json` tiene un `overrides`: `@rekog/mcp-nest-auth` declara `@nestjs/config ^4.0.4` como dependencia, y el override le hace usar la versión del proyecto. Así hay una sola copia del paquete.

### Validaciones duplicadas, a propósito
La librería valida al construir el módulo: sin `clientId` lanza «OAuthModuleOptions: clientId is required and must be provided by the user», y con un secreto corto, «OAuthModuleOptions: jwtSecret must be at least 32 characters long». Esos errores saltan al importar `AppModule`, antes que los de Zod. Por eso `authActiva` exige las tres variables completas: si falta algo, no se monta OAuth y el que habla es el `superRefine` de `env.ts`, en español.

### Las cookies del login
`/authorize` pone `oauth_session` (el id de la sesión guardada en el store) y `oauth_state`, las dos `httpOnly` y de 10 minutos. `/callback` las lee de `req.cookies`, que Express solo llena con `cookie-parser`. Sin él, la app no arranca: el chequeo busca en el router de Express una capa llamada `cookieParser` y lanza «McpAuthModule requires cookie-parser, which is not mounted on this application».

Al volver de GitHub, la librería pone además `auth_token`: un JWT con `type: 'user'` y audiencia `mcp-client`. No sirve en `/mcp`, porque el guard exige `type: 'access'`.

Un detalle de la librería: compara `oauth_state` con la sesión guardada, pero no compara el `state` que devuelve GitHub (Passport usa un store nulo cuando se le pasa el `state` a mano). No cambia nada del curso. Qué ataque deja abierto y cómo cerrarlo: [«Limitaciones conocidas de la librería»](README.md#limitaciones-conocidas-de-la-librería), punto 2.

### La pantalla de consentimiento
Aparece después del login de GitHub y antes de crear el código, porque ahí ya se sabe quién es el usuario y todavía no salió nada hacia el cliente. Muestra el nombre del cliente y el host del `redirect_uri`, y advierte cuando el redirect es loopback. El formulario hace `POST /consent` con un `consent_token` (el `state` de la sesión, que solo viaja en cookies `httpOnly`), así otra página no puede aprobar por ti. Si rechazas, el cliente recibe `error=access_denied`.

La aprobación se recuerda 30 días por usuario, cliente y scope, **solo en memoria del proceso**: cada reinicio vuelve a preguntar. Con varias instancias: [«Limitaciones conocidas de la librería»](README.md#limitaciones-conocidas-de-la-librería), punto 5.

El ataque que evita, paso a paso: el atacante registra un cliente con `redirect_uris: ["https://atacante.cl/cb"]` y le manda a alguien del equipo el link de `/authorize` con ese `client_id`. Esa persona ya autorizó la OAuth App en GitHub, así que GitHub no pregunta nada y vuelve a `/callback`. Sin consentimiento, el servidor redirigiría el código al atacante, y con su propio `code_verifier` lo canjearía. Con la pantalla, la persona ve `atacante.cl` y no aprueba.

### Qué hay dentro del token
Un JWT son tres partes en base64url separadas por puntos: header (`{"alg":"HS256","typ":"JWT"}`), payload y firma. El payload **no está cifrado**: cualquiera que tenga el token lo lee. Por eso el comando del paso 11 lo decodifica sin el secreto.

Campos del access token: `sub` (el nombre de usuario de GitHub), `azp` (el `client_id`), `iss`, `aud` y `resource`, `type: 'access'`, `scope`, `user_profile_id`, `user_data`, `iat` y `exp`. `user_data` es el perfil guardado: `id` (el id numérico de GitHub, como texto), `username`, `email`, `displayName`, `avatarUrl` y `raw`, que incluye el JSON completo que devolvió GitHub. Por eso el token es largo, y por eso tu correo, si es público, va dentro.

Al validar, el guard comprueba firma HS256 con `JWT_SECRET` (el algoritmo está fijo en `HS256`), vencimiento, `iss`, `aud` y `type`.

### JWT_SECRET: el secreto que lo sostiene todo
HS256 usa el mismo secreto para firmar y verificar. Quien tenga un token puede probar secretos sin conectarse a tu servidor, todos los que quiera. Con un secreto corto o una palabra, lo adivina y firma tokens con cualquier `username`, incluido uno de `EQUIPO_GITHUB`. `openssl rand -hex 32` entrega 64 caracteres hexadecimales, o sea 256 bits aleatorios. El mínimo de 32 caracteres de Zod es un piso, no una meta: 32 letras escritas a mano valen mucho menos.

### Errores típicos
- **`/.well-known/oauth-protected-resource` da 404**: OAuth no se montó. El log de arranque dice «(sin autenticación: solo para desarrollo)».
- **GitHub muestra `redirect_uri_mismatch`**: la callback de la OAuth App no es `{PUBLIC_URL}/callback`.
- **`400 Missing OAuth session` en `/callback`**: la cookie no volvió. Típico: abriste `/authorize` en `localhost:3000` y `PUBLIC_URL` dice `127.0.0.1:3000`. GitHub vuelve al host de `PUBLIC_URL` y las cookies son de otro host.
- **`400 Invalid client_id`**: el cliente se registró antes de un reinicio con store en memoria.

### Para leer más
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app
- https://github.com/rekog-labs/MCP-Nest/blob/main/docs/built-in-authorization-server.md
- https://datatracker.ietf.org/doc/html/rfc7519
- https://nodejs.org/api/process.html#processloadenvfilepath
