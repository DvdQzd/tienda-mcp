# Módulo 7 · MCP en producción

Al terminar, el servidor MCP exige login con GitHub (OAuth 2.1 con registro dinámico del cliente y PKCE), cada usuario ve solo las herramientas de su rol, `ajustar_stock` llega a MCP solo para el equipo, hay un resource y un prompt, y la app está lista para desplegarse con Docker y un `GET /salud`. Código final: rama `modulo-07` (parte de `modulo-06`), con 71 tests pasando (62 del módulo 6 + 9 nuevos). Duración total: unos 85 minutos.

## Flujo OAuth de un cliente MCP

```mermaid
sequenceDiagram
    autonumber
    participant C as Claude (cliente MCP)
    participant S as Servidor tienda-mcp
    participant G as GitHub
    C->>S: POST /mcp sin token
    S-->>C: 401 + WWW-Authenticate: Bearer resource_metadata="{PUBLIC_URL}/.well-known/oauth-protected-resource"
    C->>S: GET /.well-known/oauth-protected-resource y /.well-known/oauth-authorization-server<br/>POST /register (registro dinámico) → client_id
    Note over C,G: Los pasos 4 a 7 pasan por el navegador del usuario
    C->>S: GET /authorize con code_challenge (PKCE, S256) y state
    S-->>G: 302 al login de GitHub (OAuth App de la tienda)
    G-->>S: GET /callback con code y state: el servidor obtiene el usuario de GitHub
    S-->>C: 302 al redirect_uri de Claude con el código de autorización
    C->>S: POST /token con el código y el code_verifier → access token (aud = {PUBLIC_URL}/mcp)
    C->>S: POST /mcp + Authorization: Bearer → herramientas según el rol
    Note over C,S: McpAccesoGuard valida el token (firma, emisor y audiencia) y asigna el rol
```

Los pasos 1 a 8 ocurren una vez por cliente y usuario. Después, cada llamada a `/mcp` lleva el token y el guard decide qué herramientas ve. Con los valores por defecto de `@rekog/mcp-nest-auth` (no se cambian en el código), el access token dura 1 día y el refresh token 30 días. El rol se calcula en cada request a partir de `EQUIPO_GITHUB`; no viaja en el token.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [7.1 Qué falta para producción](01-que-falta-para-produccion.md) | 5 min | Entender por qué un MCP abierto no se puede publicar |
| [7.2 Cómo se autentica un cliente MCP](02-como-se-autentica-un-cliente-mcp.md) | 8 min | Seguir el flujo OAuth paso a paso, con el diagrama |
| [7.3 El servidor de autorización integrado](03-el-servidor-de-autorizacion-integrado.md) | 12 min | La OAuth App de GitHub y `McpAuthModule` |
| [7.4 Proteger /mcp con un guard](04-proteger-mcp-con-un-guard.md) | 12 min | Montar `/mcp` dentro del pipeline de Nest, con guard |
| [7.5 Roles por usuario](05-roles-por-usuario.md) | 8 min | `@ToolRoles` y herramientas visibles según quién eres |
| [7.6 Resources y prompts](06-resources-y-prompts.md) | 10 min | Las otras dos capacidades de MCP |
| [7.7 Preparar el deploy](07-preparar-el-deploy.md) | 12 min | Proxy, `/salud`, store de OAuth en Postgres y Docker |
| [7.8 Conectarlo a Claude](08-conectarlo-a-claude.md) | 10 min | El login y las herramientas desde el cliente real |
| [7.9 Tests de auth sin GitHub](09-tests-de-auth-sin-github.md) | 8 min | Emitir tokens de prueba y hablar MCP en los tests |

## Qué verificar al grabar

Nada de este módulo se probó contra GitHub real ni con un daemon de Docker. Antes de grabar:

- **Login con GitHub de punta a punta** (7.3, 7.4 y 7.8): pantalla de autorización de la OAuth App, vuelta a `/callback` y canje en `/token`.
- **Docker** (7.7): `docker build`, `docker run` y que `docker ps` muestre `(healthy)`.
- **`/salud` con Redis caído** (7.7): a los 3 segundos tiene que responder 503 con `"redis":"caído"`.
- **Pantalla de consentimiento** (7.3 y 7.8): después del login de GitHub aparece una pantalla del propio servidor con el nombre del cliente y el dominio al que vuelve. Revisar cómo se ve antes de grabar.
- **Carga del `.env`:** `curl -i localhost:3000/.well-known/oauth-protected-resource` tiene que dar 200 con `GITHUB_CLIENT_ID` en el `.env`, y el log de arranque decir «(OAuth con GitHub)».
- **Claude** (7.8): nombres de los menús de conectores, que pida confirmación antes de `ajustar_stock` y cómo muestra el resource y el prompt.

## Conceptos del módulo

**Prerrequisitos:** el servidor MCP que viene desde el módulo 1 y se completa en el 4 (tools, `@McpController`, transporte HTTP), guards y providers de Nest, y nociones de HTTP: status codes, headers, cookies y redirecciones.

- **Autenticación y autorización (7.1, 7.5):** quién eres (login con GitHub y token) y qué puedes hacer (rol `equipo` y `@ToolRoles`).
- **OAuth 2.1 en MCP (7.2):** la especificación de MCP define el flujo para transportes HTTP; Claude y los demás clientes ya lo implementan.
- **Servidor de recursos y servidor de autorización (7.2, 7.3):** `/mcp` atiende con token; la misma app emite los tokens. GitHub es solo el proveedor de identidad.
- **Discovery (7.2, 7.4):** el `401` con `WWW-Authenticate: Bearer resource_metadata=…` lleva a `/.well-known/oauth-protected-resource`, y de ahí a `/.well-known/oauth-authorization-server`.
- **Registro dinámico (7.2, 7.3):** `POST /register` le da un `client_id` a Claude sin configuración manual. Cliente público, sin secreto.
- **PKCE con S256 (7.2, 7.3):** el `code_verifier` que nunca pasa por el navegador hace inútil un código robado.
- **state e iss (7.2, 7.3):** `state` evita meterle al cliente un código ajeno; `iss` dice qué servidor emitió el código.
- **Consentimiento (7.3, 7.8):** pantalla entre el login de GitHub y el código, con el dominio al que vuelve; frena el robo de tokens con un `redirect_uri` del atacante.
- **JWT propio (7.3, 7.4):** firmado con HS256 y `JWT_SECRET`; el guard valida firma, vencimiento, `iss`, `aud` y `type`. El payload se lee sin el secreto.
- **Audiencia (7.2, 7.4, 7.9):** `aud = {PUBLIC_URL}/mcp`; un token emitido para otro recurso da 401.
- **Carga temprana del `.env` (7.3):** `McpAuthModule.forRoot` es síncrono y `ConfigModule.forRoot` es asíncrono; `process.loadEnvFile` resuelve la carrera.
- **`/mcp` como controlador con guard (7.4):** `StreamableHttpController` + `MCP_HTTP_HANDLER` saca la ruta del self-mount y la mete al pipeline de Nest.
- **allowedOrigins (7.4):** en local, solo pedidos sin `Origin` o desde localhost, contra DNS rebinding.
- **Roles por request (7.5):** `McpAccesoGuard` calcula el rol desde `EQUIPO_GITHUB` en cada request; `@ToolRoles` oculta y rechaza, y falla cerrado.
- **Resources y prompts (7.6):** `politica://{slug}` lo elige la app o el usuario; `responder_cliente` lo elige el usuario. Validar antes de armar rutas de archivo.
- **Deploy detrás de un proxy (7.7):** `trust proxy`, `PUBLIC_URL` con `https`, `GET /salud` con timeout, shutdown hooks e imagen Docker en dos etapas.
- **Store de OAuth (7.7, 7.8):** en memoria se pierde al reiniciar; en Postgres (`rekog_mcp_auth_*`) sobrevive y funciona con varias instancias.
- **Tests sin GitHub (7.9):** tokens firmados con `JwtTokenService` y un cliente MCP real contra `app.listen(0)`.
