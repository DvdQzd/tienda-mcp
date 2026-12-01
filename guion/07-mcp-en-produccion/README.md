# Módulo 7 · MCP en producción

Al terminar, el servidor MCP exige login con GitHub (OAuth 2.1 con registro dinámico del cliente y PKCE), cada usuario ve solo las herramientas de su rol, `ajustar_stock` llega a MCP solo para el equipo, hay un resource y un prompt, y la app está lista para desplegarse con Docker y un `GET /salud`. Código final: rama `modulo-07` (parte de `modulo-06`), con 68 tests pasando (59 del módulo 6 + 9 nuevos). Duración total: unos 85 minutos.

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

- **Carga del `.env`:** con el código actual de `modulo-07`, `McpModule.registrar()` lee `process.env` antes de que `ConfigModule` cargue el `.env` (ver hallazgos de la revisión). Si el arreglo no está aplicado, OAuth queda apagado aunque el `.env` tenga `GITHUB_CLIENT_ID`, y el log igual dice «(OAuth con GitHub)». Prueba rápida: `curl -i localhost:3000/.well-known/oauth-protected-resource` tiene que dar 200, no 404. Mientras tanto, arranca con `set -a; source .env; set +a; npm run start:dev`.
- **Login con GitHub de punta a punta** (7.3, 7.4 y 7.8): pantalla de autorización de la OAuth App, vuelta a `/callback` y canje en `/token`.
- **Docker** (7.7): `docker build`, `docker run` y que `docker ps` muestre `(healthy)`.
- **`/salud` con Redis caído** (7.7): puede quedarse esperando en vez de responder 503 (ver hallazgos). Para el demo se usa Postgres.
- **Pantalla de consentimiento:** si se aplica el arreglo que la activa (ver hallazgos), después del login de GitHub aparece una pantalla del propio servidor con el nombre del cliente y el dominio al que vuelve. Hay que mostrarla en 7.3 y 7.8 y explicar para qué está.
- **Claude** (7.8): nombres de los menús de conectores, que pida confirmación antes de `ajustar_stock` y cómo muestra el resource y el prompt.
