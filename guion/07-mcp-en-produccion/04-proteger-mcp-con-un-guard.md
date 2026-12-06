# 7.4 Proteger /mcp con un guard

> Módulo 7 · MCP en producción · 12 min · código: rama `modulo-07`

**Objetivo:** que `/mcp` sea un controlador de Nest con un guard que exige un access token válido.

## Antes de grabar
- Código como quedó al final de 7.3, `docker compose up -d`, `.env` con las credenciales de GitHub (y la misma advertencia de carga del `.env` de 7.3).
- El `TOKEN` de 7.3 a mano (dura 1 día). Si venció, repetir los pasos 10 y 11 de 7.3.
- MCP Inspector instalado (`npm run inspector`).
- Abiertos: `src/mcp/mcp.module.ts`, `src/app.module.ts`, `src/main.ts` y `test/helpers.ts`.

## En pantalla
1. Log de arranque actual: «MCP streamable-http transport mounted at /mcp». El transporte se cuelga solo del adaptador HTTP, por fuera del pipeline de Nest: ahí un guard no corre.
2. Crear `src/mcp/mcp-http.controller.ts`:
   ```ts
   @Controller('mcp')
   @UseGuards(McpAccesoGuard)
   export class McpHttpController extends StreamableHttpController {}
   ```
3. Crear `src/mcp/mcp-acceso.guard.ts`, versión de esta lección: inyecta `'MCP_AUTH_ACTIVA'` y `ModuleRef`. Si la auth no está activa, deja pasar. Si está activa, busca `McpAuthJwtGuard` con `moduleRef.get(..., { strict: false })` y llama a su `canActivate`, que lanza 401 si no hay token válido. (Los roles y `ConfigService` llegan en 7.5.)
4. `src/mcp/mcp.module.ts`, completar `registrar()`: `controllers: [McpHttpController]` y los providers `TRANSPORTE_MCP` (un `StreamableHttpTransport`; si `PUBLIC_URL` es `localhost`, con `security: { allowedOrigins: 'localhost' }`), `MCP_STRATEGY` (la `McpStrategy` con ese transporte), `MCP_HTTP_HANDLER` (lee `transporte.httpHandlers`), `'MCP_AUTH_ACTIVA'` y `McpAccesoGuard`. `exports: [MCP_STRATEGY]`. En `main.ts`, el log de arranque pasa a leer `app.get<boolean>('MCP_AUTH_ACTIVA')`: el mismo valor que usó `McpModule`, así el log nunca dice «(OAuth con GitHub)» si OAuth quedó apagado.
5. `src/app.module.ts`: borrar `export const mcp` y el import de `McpStrategy` y `StreamableHttpTransport`.
6. Crear `src/configurar-app.ts` con `configurarApp(app)`: `app.use(cookieParser())` y la estrategia sacada del contenedor (`app.get<McpStrategy>(MCP_STRATEGY)`), con `setHttpAdapter`, `connectMicroservice` y `startAllMicroservices`. `src/main.ts` queda con `await configurarApp(app)` (se van el `cookieParser` y las tres líneas de MCP). En `test/helpers.ts`, `await configurarApp(app)` antes de `app.init()`.
7. Reiniciar. Log nuevo: «self-mount disabled — a controller owns the route».
8. Sin token:
   ```bash
   curl -si -X POST localhost:3000/mcp -H 'content-type: application/json' \
     -H 'accept: application/json, text/event-stream' \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | head -5
   # HTTP/1.1 401 Unauthorized
   # WWW-Authenticate: Bearer resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource"
   ```
   Con `-H 'authorization: Bearer inventado'`: también 401.
9. MCP Inspector → transporte Streamable HTTP, URL `http://localhost:3000/mcp`, en Authentication pegar el `TOKEN` de 7.3 como Bearer (verificar el nombre del campo en la versión del Inspector) → Connect → List Tools: las cinco herramientas de lectura.

## Decir sí o sí
- Por defecto el transporte monta `/mcp` por fuera del pipeline de Nest, sin guards. Al declarar el controlador, la ruta pasa a ser de Nest y el guard corre antes de que cualquier mensaje llegue a una herramienta.
- Leer `transporte.httpHandlers` en el provider `MCP_HTTP_HANDLER` es lo que le avisa al transporte que la ruta la monta nuestro controlador. Por eso el log cambia.
- El 401 lleva el header `WWW-Authenticate` con la URL de la metadata: es el paso 2 del diagrama, y es lo que le permite a Claude descubrir el login solo.
- `McpAuthJwtGuard` revisa firma, emisor, tipo de token y audiencia. Un token firmado con el mismo secreto pero para otro recurso no pasa.
- La estrategia deja de ser una constante del módulo: con un provider, cada app (y cada test) tiene la suya. `configurarApp()` la comparten `main.ts` y los tests, así los tests prueban la misma configuración que producción.
- Sin `GITHUB_CLIENT_ID`, el guard deja pasar: es el modo de desarrollo local. Por eso, en local, el transporte solo acepta pedidos sin `Origin` (Claude Code, el Inspector, curl) o desde páginas de `localhost`: una página cualquiera abierta en tu navegador no puede llamar a tu `/mcp` abierto. En producción protege OAuth.

## Cierre
- `npx tsc --noEmit` sin errores, el `curl` del paso 8 da 401 y `npm test` sigue en verde con los 74 tests del módulo 6 (ninguno llama a `/mcp` todavía). En la próxima lección el guard, además de dejar pasar, decide qué rol tiene cada usuario.

## A fondo

### Self-mount contra controlador
Sin controlador, `StreamableHttpTransport` registra `POST`, `GET` y `DELETE` directo en el adaptador HTTP. La documentación de la librería lo dice claro: esa ruta queda fuera del pipeline de Nest, así que no toma guards, interceptores, `setGlobalPrefix` ni versionado.

`StreamableHttpController` es una clase abstracta con tres métodos (`post`, `get`, `delete`) que delegan en un `McpHttpHandler`. Ese handler lo recibe por una propiedad inyectada con el token `MCP_HTTP_HANDLER`, no por el constructor. Por eso `McpHttpController` no necesita constructor ni `super()`. Los métodos usan `@Res()`: la respuesta (y el stream SSE, si lo hay) la escribe el SDK de MCP, no Nest.

### Por qué leer httpHandlers cambia el log
El getter `httpHandlers` del transporte marca la ruta como «tomada» la primera vez que alguien lo lee. El provider `MCP_HTTP_HANDLER` lo lee cuando Nest arma el contenedor, antes de que la estrategia empiece a escuchar. Cuando arranca, el transporte ve la marca y no se monta solo. El log pasa a «MCP streamable-http transport ready (stateless, self-mount disabled — a controller owns the route)». Si ves las dos rutas o el log viejo, el provider no se está leyendo.

### Stateless: cada request es independiente
`statefulMode` viene en `false`. Cada `POST /mcp` crea un servidor MCP, lo atiende y lo descarta. `GET` y `DELETE` responden `405`. Por eso el token tiene que ir en cada request, y por eso el guard corre en cada una: no hay sesión que recuerde al usuario.

### El orden dentro de Nest
Un request pasa por middleware (aquí `cookie-parser` y los parsers de body), después por guards, después por interceptores y pipes, y al final por el handler. El guard decide antes de que el body llegue al SDK de MCP.

`McpAuthJwtGuard.canActivate()` hace esto:
1. Lee `Authorization` y lo parte por el espacio. Solo acepta `Bearer` con B mayúscula.
2. Sin token: pone `WWW-Authenticate` y lanza `UnauthorizedException('Access token required')`.
3. Con token: `JwtTokenService.validateToken(token, { type: 'access', audience: resource })`. Si falla, el mismo header y `'Invalid or expired access token'`. La razón exacta queda en el log como warning («Token rejected: audience mismatch…», «issuer mismatch…», «jwt expired»).
4. Si pasa, arma `request.user` con el payload y le agrega `username`, `email`, `name`, `scopes` y `roles` sacados de `user_data`.

La excepción la convierte en respuesta el filtro de Nest: `401` con `{"message":"Access token required","error":"Unauthorized","statusCode":401}`. El header se puso en la respuesta antes de lanzar, así que sale igual.

### Por qué ModuleRef y no inyección directa
Sin OAuth, `McpAuthModule` no se importa y `McpAuthJwtGuard` no existe en el contenedor. Si el guard lo pidiera en el constructor, la app no arrancaría en modo desarrollo («Nest can't resolve dependencies of the McpAccesoGuard»). `moduleRef.get(McpAuthJwtGuard, { strict: false })` lo busca recién al primer request y en todo el contenedor. Se obtiene la instancia del módulo de auth, que tiene inyectadas las opciones con el `resource`. Sin ellas, la librería avisa que no puede revisar la audiencia.

### La estrategia como provider
Antes, `export const mcp = new McpStrategy(...)` vivía al cargar `app.module.ts`: una sola instancia por proceso. Vitest carga el módulo una vez por archivo de test y levanta varias apps, que compartían esa instancia. Ahora `TRANSPORTE_MCP`, `MCP_STRATEGY` y `MCP_HTTP_HANDLER` son providers. Cada app tiene los suyos, y la estrategia y el controlador usan el mismo transporte porque los dos inyectan `TRANSPORTE_MCP`.

`configurarApp()` toma la estrategia del contenedor y la conecta como microservicio de Nest (`connectMicroservice({ strategy })`). Por eso las herramientas usan `@Payload()` y `@Ctx()` de `@nestjs/microservices`: para Nest, cada mensaje MCP es un mensaje de un transporte propio.

### allowedOrigins y el ataque que evita
El riesgo es el DNS rebinding: una página maliciosa abierta en tu navegador hace que su dominio apunte a `127.0.0.1` y le habla a tu `/mcp` abierto. El navegador siempre manda el header `Origin` con el dominio de la página, y eso no se puede falsificar desde JavaScript.

Con `security: { allowedOrigins: 'localhost' }`, el transporte acepta pedidos sin `Origin` (curl, Claude Code, Node) o con `Origin` de `localhost`, `127.0.0.1` o `[::1]`, en cualquier puerto. El resto recibe `403` con un error JSON-RPC (código `-32000`), antes de leer el body.

En producción no se activa, por dos razones. Una página ajena no puede adjuntar tu token Bearer: no es una cookie, el navegador no lo manda solo, así que recibe `401`. Y un allowlist de localhost bloquearía con `403` a cualquier cliente web legítimo en otro dominio.

### Riesgos de configuración
- **`PUBLIC_URL` mal puesta en producción.** Si queda en `http://localhost:3000`, la metadata publica URL de localhost, la callback de GitHub apunta a tu máquina y además se activa el filtro de origen. Nada funciona. Revísala siempre con `curl https://<tu-dominio>/.well-known/oauth-protected-resource`.
- **OAuth apagado sin darte cuenta.** Si falta `GITHUB_CLIENT_ID` en la plataforma, Zod no reclama (es opcional) y `/mcp` queda abierto. La única señal es el log: «(sin autenticación: solo para desarrollo)». Míralo en cada deploy.

### Errores típicos
- **`401 Access token required` con token**: escribiste `bearer` en minúscula, o el header no llegó.
- **`406 Not Acceptable: Client must accept both application/json and text/event-stream`**: el guard ya te dejó pasar; falta el header `accept` en tu `curl`.
- **`403` con error JSON-RPC en local**: una página web llamó a `/mcp` desde un origen que no es localhost.

### Para leer más
- https://docs.nestjs.com/guards
- https://github.com/rekog-labs/MCP-Nest/blob/main/docs/built-in-authorization-server.md
- https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
