# 7.9 Tests de auth sin GitHub

> Módulo 7 · MCP en producción · 8 min · código: rama `modulo-07`

**Objetivo:** probar el 401, la audiencia, los roles, el resource, el prompt y `/salud` con tokens de prueba y un cliente MCP real, sin llamar a GitHub.

## Antes de grabar
- Código como quedó al final de 7.7, `docker compose up -d` (los tests usan la base `tienda_test` y la db 1 de Redis).
- No hace falta `.env` con credenciales: `test/setup.ts` pone las suyas.
- Abiertos: `test/setup.ts` y `test/mcp-produccion.spec.ts`.

## En pantalla
1. `npm i -D @modelcontextprotocol/client`.
2. `test/setup.ts`: OAuth activo con credenciales falsas (`GITHUB_CLIENT_ID=github-client-de-prueba`, secreto, `JWT_SECRET` de más de 32 caracteres), `EQUIPO_GITHUB=persona-del-equipo`, `OAUTH_STORE=memoria` y `PUBLIC_URL=http://localhost:3000`. Nunca se llama a GitHub.
3. `test/mcp-produccion.spec.ts`, los dos helpers:
   - `token(app, username, recurso)`: `JwtTokenService.generateTokenPair()` emite el mismo access token que entregaría `/token` después del login, con `user_data: { username }`.
   - `clienteMcp(app, accessToken)`: `app.listen(0)` (puerto libre) y un `Client` de `@modelcontextprotocol/client` con `StreamableHTTPClientTransport` y el header `Authorization: Bearer`.
4. Los tres bloques, sin leer cada línea:
   - **OAuth en el servidor MCP** (4 tests): 401 con `WWW-Authenticate`, metadata en los dos `/.well-known`, registro dinámico y `/authorize` que redirige a `github.com/login/oauth/authorize`, y un token para `https://otro-servidor.cl/mcp` que da 401.
   - **Herramientas según el rol** (2 tests): un usuario cualquiera no ve `ajustar_stock` y si la llama recibe «requires roles: equipo»; `Persona-Del-Equipo` (con mayúsculas) la ve con `destructiveHint` y deja el stock de `POL-NEG-M` en 8.
   - **Resources, prompts y salud** (3 tests): `politica://despacho`, el intento con `politica://..%2F..%2F.env`, el prompt `responder_cliente` y `/salud`.
5. `npx vitest run test/mcp-produccion.spec.ts` → 9 tests en verde.
6. `npm test` → 83 tests en verde.

## Decir sí o sí
- El login con GitHub es lo único que no se prueba automáticamente. Todo lo que pasa después de tener un token, sí.
- El token de prueba no es un atajo: lo firma el mismo `JwtTokenService` con el mismo secreto, y pasa por el mismo guard que en producción.
- El cliente MCP de los tests es el mismo SDK que usan los clientes reales: si el test lista herramientas, un cliente real también.
- `crearApp()` llama a `configurarApp()`, igual que `main.ts`: los tests prueban la misma configuración que producción.

## Cierre
- `npm test` con 83 tests en verde (74 del módulo 6 + 9 de `mcp-produccion.spec.ts`). Cierre del módulo: el servidor MCP pide login, filtra por rol y está listo para desplegarse. En el módulo 8 vemos qué pasa cuando nadie está mirando: trazas, costos, evals y seguridad.

## A fondo

### Por qué setup.ts alcanza para activar OAuth
`vitest.config.mts` declara `setupFiles: ['test/setup.ts']`. Vitest ejecuta ese archivo antes de cargar cada archivo de test. Recién después se importa `test/helpers.ts`, que importa `AppModule`, y en ese momento corre `McpModule.registrar()`, que lee `process.env`. Por eso las variables de `setup.ts` alcanzan a decidir si se monta OAuth.

`registrar()` también llama a `process.loadEnvFile('.env')` si existe tu `.env`, pero no pisa lo que ya puso `setup.ts`. Si tu `.env` tiene una variable que `setup.ts` no define (por ejemplo `OAUTH_STORE=postgres`), esa sí entraría. Por eso `setup.ts` fija explícitamente las seis de OAuth.

Un efecto que conviene conocer: `registrar()` corre una vez por archivo de test, así que `McpAuthModule.forRoot` también. El store en memoria se crea ahí (`useValue: new MemoryStore()`), y todas las apps que levanta un mismo archivo comparten esos clientes registrados. Los tests de este módulo no dependen de eso.

### Qué emite generateTokenPair
`token(app, username, recurso)` llama a `JwtTokenService.generateTokenPair(userId, clientId, scope, resource, extras)`, el mismo método que usa `/token` después del login. Firma con `JWT_SECRET`, pone `iss` (de `PUBLIC_URL`), `aud` y `resource` (el cuarto argumento), `type: 'access'` y `user_data`.

Hay una diferencia con el login real: ahí `sub` es el `username` de GitHub y `user_data` trae el perfil completo. Aquí `sub` es `usuario-<username>` y `user_data` solo `{ username }`. No importa, porque el guard arma `request.user.username` desde `user_data.username`, y eso es lo único que usan el rol y `ajustar_stock`.

### Por qué 127.0.0.1 en un puerto cualquiera sirve con un token para localhost:3000
`clienteMcp()` hace `app.listen(0)`: el sistema operativo asigna un puerto libre. El cliente se conecta a `http://127.0.0.1:<puerto>/mcp`, pero el token dice `aud: http://localhost:3000/mcp`. Pasa igual, porque el guard no compara el `aud` con la URL del request: lo compara con la opción `resource` configurada. Es el mismo motivo por el que en producción no importa cómo el proxy reescriba el host.

El filtro de origen está activo (`PUBLIC_URL` es localhost), pero el cliente de Node no manda `Origin`, así que no lo afecta.

### Lo que prueba cada test, y cómo falla
- **401 sin token**: el guard corre antes del transporte. Si alguien vuelve a montar `/mcp` solo (sin el controlador), ya no da 401 y el test falla.
- **Metadata**: verifica `resource`, `authorization_servers`, `registration_endpoint` y que `S256` esté anunciado. Si `PUBLIC_URL` o `resource` se arman mal, falla aquí.
- **Registro y `/authorize`**: se registra un cliente público y se pide `/authorize` con el `code_challenge` de la RFC 7636. El test solo mira el header `Location` del 302: empieza con `https://github.com/login/oauth/authorize` y lleva `client_id=github-client-de-prueba`. Nunca sigue la redirección, así que nunca sale a internet. De paso confirma que `cookie-parser` está montado: sin él, la app ni siquiera arrancaría (ver más abajo).
- **Token de otro servidor**: firmado con el mismo secreto, pero con `aud: https://otro-servidor.cl/mcp`. Da 401 y en el log queda «Token rejected: audience mismatch». Este test cubre el requisito de audiencia de la especificación (RFC 8707).
- **Roles**: `listTools()` sin `ajustar_stock`, y `callTool()` rechazado con «requires roles: equipo» (es un error JSON-RPC, por eso `rejects.toThrow`). Con `Persona-Del-Equipo` prueba además que la comparación no distingue mayúsculas, y el stock de `POL-NEG-M` pasa de 3 a 8.
- **Resource, prompt y salud**: el resource con la barra codificada cubre el path traversal de 7.6.

### Por qué configurarApp va antes de app.init()
`app.init()` dispara `onApplicationBootstrap`, y ahí `CookieParserCheckService` busca `cookie-parser` en el router de Express. Si `configurarApp()` corriera después, la app no arrancaría con el error de cookie-parser. En `main.ts` pasa lo mismo: `configurarApp()` va antes de `app.listen()`, que es quien llama a `init()`.

### Lo que estos tests no cubren
Todo lo que pasa en el navegador queda fuera: el login de GitHub, `/callback`, la pantalla de consentimiento y el canje real en `/token` con el `code_verifier`. Esos pasos se prueban a mano en 7.3 y 7.8. Si quisieras probar `/token` aquí, tendrías que meter un código de autorización directo en el store (`IOAuthStore.storeAuthCode`) y canjearlo; no está hecho en el curso.

### Errores típicos
- **Todos los tests de MCP dan 401**: `JWT_SECRET` de `setup.ts` y el que firmó no coinciden, o `PUBLIC_URL` cambió y el `RECURSO` del test quedó viejo.
- **Ningún test arranca y el error menciona cookie-parser**: se movió `configurarApp()` después de `app.init()` o se borró `app.use(cookieParser())`.

### Para leer más
- https://github.com/modelcontextprotocol/typescript-sdk
- https://datatracker.ietf.org/doc/html/rfc8707
