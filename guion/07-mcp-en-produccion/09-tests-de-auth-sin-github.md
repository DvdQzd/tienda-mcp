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
6. `npm test` → 68 tests en verde.

## Decir sí o sí
- El login con GitHub es lo único que no se prueba automáticamente. Todo lo que pasa después de tener un token, sí.
- El token de prueba no es un atajo: lo firma el mismo `JwtTokenService` con el mismo secreto, y pasa por el mismo guard que en producción.
- El cliente MCP de los tests es el mismo SDK que usan los clientes reales: si el test lista herramientas, un cliente real también.
- `crearApp()` llama a `configurarApp()`, igual que `main.ts`: los tests prueban la misma configuración que producción.

## Cierre
- `npm test` con 68 tests en verde (59 del módulo 6 + 9 de `mcp-produccion.spec.ts`). Cierre del módulo: el servidor MCP pide login, filtra por rol y está listo para desplegarse. En el módulo 8 vemos qué pasa cuando nadie está mirando: trazas, costos, evals y seguridad.
