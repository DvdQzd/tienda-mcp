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
- `npx tsc --noEmit` sin errores, el `curl` del paso 8 da 401 y `npm test` sigue en verde con los 62 tests del módulo 6 (ninguno llama a `/mcp` todavía). En la próxima lección el guard, además de dejar pasar, decide qué rol tiene cada usuario.
