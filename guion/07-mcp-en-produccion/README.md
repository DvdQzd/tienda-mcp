# Módulo 7 · MCP en producción

Al terminar, el servidor MCP exige login con GitHub (OAuth 2.1 con registro dinámico del cliente y PKCE), cada usuario ve solo las herramientas de su rol, `ajustar_stock` llega a MCP solo para el equipo, hay un resource y un prompt, y la app está lista para desplegarse con Docker y un `GET /salud`. Código final: rama `modulo-07` (parte de `modulo-06`), con 83 tests pasando (62 del módulo 6 + 9 nuevos). Duración total: unos 85 minutos.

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

## Limitaciones conocidas de la librería

Son cinco comportamientos de `@rekog/mcp-nest-auth` 2.1.0, revisados en su código. No son errores de nuestro código y no cambian lo que se graba. El detalle técnico está en el «A fondo» de cada lección; aquí va qué nos afecta hoy y qué haría quien lo lleve a producción. Las mitigaciones no están probadas: son el punto de partida.

| # | Limitación | Dónde se ve | ¿Nos afecta hoy? |
| --- | --- | --- | --- |
| 1 | No manda el `scope` a GitHub | 7.3 | No |
| 2 | No compara el `state` que vuelve de GitHub | 7.3 | Poco |
| 3 | Ignora el `resource` que pide el cliente | 7.2 | No |
| 4 | Los refresh tokens no se pueden revocar | 7.2, 7.8 | Sí |
| 5 | El consentimiento se recuerda solo en memoria | 7.3, 7.7 | Solo molesta |

### 1. El scope `user:email` no llega a GitHub
`GitHubOAuthProvider` declara `scope: ['user:email']`, pero nadie se lo pasa a Passport: ni las `strategyOptions` del provider ni el `passport.authenticate` de `/authorize`. GitHub entrega solo lo público. Además, `passport-github` consulta `/user/emails` solo si su opción `scope` incluye `user:email`, así que tampoco lo hace.

- **Impacto aquí:** ninguno hoy. El rol sale de comparar `username` con `EQUIPO_GITHUB`, y el `username` (el `login` de GitHub) es público. Nuestro código no lee `email` en ninguna parte. Lo único que cambia: `user_data.email` queda vacío si el correo es privado.
- **En producción:** si un día necesitas el correo, pasa el scope con un provider propio en `mcp.module.ts`:

```ts
import { GitHubOAuthProvider, type OAuthProviderConfig } from '@rekog/mcp-nest-auth';

const GitHubConCorreo: OAuthProviderConfig = {
  ...GitHubOAuthProvider,
  strategyOptions: (opciones) => ({
    ...GitHubOAuthProvider.strategyOptions(opciones),
    scope: ['user:email'],
  }),
};
```

Ojo con el costo: `passport-github` agrega al perfil todos los correos de la cuenta, también los privados. La librería guarda ese perfil completo en `raw`, y `raw` viaja en `user_data` dentro del token, que no está cifrado (7.3).

### 2. El `state` que vuelve de GitHub no se compara
En `/callback`, la librería compara la cookie `oauth_state` con la sesión guardada: los dos valores son suyos. El `state` que GitHub devuelve en la URL no lo revisa nadie, porque Passport usa un store nulo que acepta cualquier valor. Hay más: `/authorize` le pasa a GitHub `req.cookies.oauth_state`, la cookie del request que llega, no la que acaba de crear. En un primer login esa cookie no existe, así que a GitHub no le llega `state`.

- **Impacto aquí:** deja abierto un CSRF de login en el tramo con GitHub. El atacante entra a GitHub con su cuenta, guarda su URL de `/callback?code=…` y logra que la víctima la abra a mitad de su propio login (la sesión dura 10 minutos). El cliente de la víctima queda conectado con la cuenta del atacante. El atacante no se lleva ningún token, así que el daño para la tienda es bajo. La pantalla de consentimiento ayuda a notarlo: muestra con qué cuenta se va a autorizar.
- **En producción:** parchar el `dist` de la librería (por ejemplo con `patch-package`) con dos cambios en `mcp-oauth.controller.js`. En `/authorize`, mandar a GitHub el `sessionState` recién creado. En `/callback`, rechazar si `req.query.state` no es igual a la cookie `oauth_state`. Y reportarlo en el repo de la librería, para que el parche dure poco.

### 3. El `resource` del cliente se ignora
`/authorize` usa siempre su opción `resource` y no lee el `resource` que manda el cliente (RFC 8707). Pida lo que pida, el token sale con `aud: {PUBLIC_URL}/mcp`.

- **Impacto aquí:** ninguno. Hay un solo recurso, y Claude pide justo ese: exige que el `resource` de la metadata sea igual a la URL que pegaste (7.8). Un cliente que pidiera otro recurso recibiría igual un token para nuestro `/mcp`, en vez de un rechazo.
- **En producción:** un servidor MCP por deploy, cada uno con su `PUBLIC_URL` y su `JWT_SECRET`. El token de uno no pasa el guard del otro, porque el `aud` no calza: lo cubre el test «Token de otro servidor» de 7.9. Si un mismo servidor de autorización tiene que emitir tokens para varios recursos, esta librería no sirve; hace falta uno que soporte RFC 8707 (7.2).

### 4. Los refresh tokens no se pueden revocar
Son JWT sin estado. `/token` revisa firma, vencimiento, `type`, audiencia y que el cliente siga registrado, nada más. No hay endpoint de revocación ni lista de tokens. Cada refresh entrega un refresh token nuevo de 30 días, y el anterior sigue sirviendo.

- **Impacto aquí:** sí importa. Un refresh token robado da acceso sin fecha de término si se renueva antes de 30 días. Cualquier cuenta de GitHub puede conectarse y usar las herramientas sin rol, por diseño; lo crítico es `ajustar_stock`. Eso sí se corta: sacar el `username` de `EQUIPO_GITHUB` y reiniciar le quita el rol en el request siguiente, porque el rol no viaja en el token (7.5).
- **En producción**, de más fino a más bruto:
  - **Una conexión:** con `OAUTH_STORE=postgres`, borrar de `rekog_mcp_auth_clients` la fila con ese `client_id` (el `azp` del token). El próximo refresh responde `400` con «Invalid client_id». El access token vigente sigue sirviendo hasta su `exp`: como mucho 1 día.
  - **Ventana más corta:** bajar `jwtAccessTokenExpiresIn` y `jwtRefreshTokenExpiresIn` en `McpAuthModule.forRoot`.
  - **Una persona en todo `/mcp`:** una lista de bloqueo por `username` en `McpAccesoGuard`. Es código nuevo; el curso no lo trae.
  - **Todos:** cambiar `JWT_SECRET` y reiniciar (7.8).
  - **Revocación de verdad:** un servidor de autorización externo (7.2).

### 5. El consentimiento aprobado vive en memoria
`ConsentService` guarda las aprobaciones en un `Map` del proceso, no en el store. Pasa igual con `OAUTH_STORE=postgres`.

- **Impacto aquí:** solo molesta. Después de cada deploy o reinicio, la pantalla vuelve a aparecer en el próximo login. Con dos instancias detrás de un balanceador, aparece cada vez que el login cae en la instancia que no la recuerda. El login funciona igual con varias instancias, porque las sesiones están en Postgres (7.7). El refresh no pasa por la pantalla: quien ya está conectado no lo nota.
- **En producción:** aceptarlo. La librería lo hizo así a propósito: una aprobación olvidada cuesta una pantalla, no da un permiso. Si prefieres que todas las instancias se porten igual, `consent: { enabled: true, rememberForMs: 0 }` pregunta siempre. Lo que no conviene es apagar el consentimiento: es lo que frena el robo de tokens de 7.3.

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
- **Store de OAuth (7.7, 7.8):** en memoria se pierde al reiniciar; en Postgres (`rekog_mcp_auth_*`) sobrevive y funciona con varias instancias. El consentimiento aprobado no se guarda ahí.
- **Tests sin GitHub (7.9):** tokens firmados con `JwtTokenService` y un cliente MCP real contra `app.listen(0)`.
