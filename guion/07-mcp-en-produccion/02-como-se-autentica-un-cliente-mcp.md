# 7.2 Cómo se autentica un cliente MCP

> Módulo 7 · MCP en producción · 8 min · código: rama `modulo-07`

**Objetivo:** seguir el flujo OAuth de un cliente MCP de punta a punta antes de escribir código.

## Antes de grabar
- Sin código: la lección es el diagrama «Flujo OAuth de un cliente MCP» del [README del módulo](README.md), en pantalla completa (vista previa de Markdown o una lámina con el mismo dibujo).
- Opcional: la página de autorización de la especificación de MCP abierta en el navegador, solo para mostrar que existe.

## En pantalla
1. Los tres participantes: Claude (el cliente), nuestro servidor (que va a ser servidor de recursos *y* servidor de autorización) y GitHub (donde el usuario inicia sesión).
2. Pasos 1 y 2: `POST /mcp` sin token, respuesta 401 con el header `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource"`. El 401 le dice al cliente dónde seguir.
3. Paso 3: el cliente lee `/.well-known/oauth-protected-resource` (quién autoriza y para qué recurso) y `/.well-known/oauth-authorization-server` (dónde están `/authorize`, `/token` y `/register`), y se registra en `/register`. Recibe un `client_id`.
4. Pasos 4 a 7, en el navegador del usuario: `/authorize` con PKCE, redirección al login de GitHub, vuelta a `/callback` con el usuario y redirección a Claude con un código de autorización.
5. Paso 8: `POST /token` con el código y el `code_verifier`. Sale un access token.
6. Paso 9: cada `POST /mcp` lleva `Authorization: Bearer <token>`, y el servidor decide qué herramientas muestra según el rol.

## Decir sí o sí
- Claude no necesita que le configures un `client_id`: se registra solo (registro dinámico). El usuario solo pega una URL.
- PKCE: el cliente manda en `/authorize` el hash de un secreto (`code_challenge`) y en `/token` el secreto (`code_verifier`). Si alguien intercepta el código, sin el secreto no le sirve. Solo se acepta S256.
- GitHub autentica al usuario, pero el token que recibe Claude lo emite nuestro servidor, no GitHub. El token de GitHub nunca sale del servidor.
- El token va dirigido a este servidor: su audiencia (`aud`) es la URL de `/mcp`. Un token emitido para otro servidor no sirve aquí.
- El rol no va en el token: el servidor lo calcula en cada request. Por eso un cambio en la lista del equipo no obliga a nadie a volver a iniciar sesión: basta reiniciar la app con la variable nueva.

## Cierre
- Quedan claras las rutas que hay que tener: `/.well-known/*`, `/register`, `/authorize`, `/callback` y `/token`. En la próxima lección no las escribimos a mano: las pone `McpAuthModule`.

## A fondo

### Los papeles de OAuth en este proyecto
- **Servidor de recursos:** `/mcp`. Recibe el token y decide si atiende.
- **Servidor de autorización:** también nuestra app. Publica la metadata y atiende `/register`, `/authorize`, `/consent` y `/token`. Emite los tokens.
- **Cliente:** Claude, Claude Code o el Inspector.
- **Dueño del recurso:** la persona que inicia sesión.
- **Proveedor de identidad:** GitHub. Para GitHub, nuestra app es a su vez un cliente OAuth más (la OAuth App de la tienda).

### Qué viaja en cada paso
Con `PUBLIC_URL=http://localhost:3000`:

1. **`POST /mcp` sin `Authorization`.** Responde `401` con `WWW-Authenticate: Bearer resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource"`. Este header lo exige la especificación (RFC 9728). Sin él, Claude no sabe dónde seguir.
2. **`GET /.well-known/oauth-protected-resource`.** Devuelve `resource: "http://localhost:3000/mcp"`, `authorization_servers: ["http://localhost:3000"]` y `bearer_methods_supported: ["header"]`. Claude usa solo el primer servidor de autorización de la lista.
3. **`GET /.well-known/oauth-authorization-server`** (RFC 8414). Trae `issuer`, `authorization_endpoint`, `token_endpoint`, `registration_endpoint`, `code_challenge_methods_supported: ["S256"]`, `grant_types_supported: ["authorization_code", "refresh_token"]`, `scopes_supported: ["offline_access"]` y `authorization_response_iss_parameter_supported: true`. El `issuer` tiene que ser igual a la URL desde donde se pidió el documento; la librería se niega a arrancar si no calzan.
4. **`POST /register`** (RFC 7591, registro dinámico). Claude manda JSON con `client_name`, `redirect_uris` y `token_endpoint_auth_method: "none"`. Recibe `201` con un `client_id` de la forma `<nombre>_<16 caracteres hex>`. Con `none` no hay `client_secret`: es un cliente público, y la prueba de que es el mismo cliente la da PKCE.
5. **`GET /authorize` en el navegador.** Antes, el cliente genera un `code_verifier` aleatorio y calcula `code_challenge = BASE64URL(SHA256(code_verifier))`. La URL lleva `response_type=code`, `client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`, `state` y `resource`. El servidor valida `client_id` y `redirect_uri` (coincidencia exacta; en loopback acepta cualquier puerto). Si algo de eso falla, responde `400` y no redirige: todavía no confía en esa URL. Después guarda una sesión de 10 minutos, pone las cookies `oauth_session` y `oauth_state`, y redirige a `https://github.com/login/oauth/authorize` con el `GITHUB_CLIENT_ID` y `redirect_uri={PUBLIC_URL}/callback`.
6. **GitHub** muestra su login y la autorización de la OAuth App, y vuelve a `/callback?code=…`.
7. **`/callback`.** Por detrás, el servidor canjea el código de GitHub por un token de GitHub (con `GITHUB_CLIENT_SECRET`) y lee el perfil en `https://api.github.com/user`. Con el perfil muestra el consentimiento. Al aprobar, crea **su propio** código de autorización (32 bytes aleatorios, vence en 10 minutos), atado al `client_id`, al `redirect_uri`, al `code_challenge` y al usuario. Redirige a `redirect_uri?code=…&state=…&iss=http://localhost:3000`. El token de GitHub no se guarda en ninguna parte.
8. **`POST /token`** como formulario (`application/x-www-form-urlencoded`) con `grant_type=authorization_code`, `code`, `client_id`, `code_verifier` y `redirect_uri`. El servidor revisa que el código exista y no haya vencido, que el `client_id` sea el mismo, que el `redirect_uri` (si viene) sea idéntico y que `SHA256(code_verifier)` dé el `code_challenge` guardado. Responde `{ access_token, token_type: "bearer", expires_in: 86400, refresh_token }` y borra el código: sirve una sola vez.
9. **Cada `POST /mcp`** lleva `Authorization: Bearer <access_token>`. La especificación pide mandarlo en todas las requests, aunque sean de la misma sesión lógica.

### Qué protege PKCE
El código del paso 7 viaja en una URL. Esa URL puede quedar en el historial, en un log de proxy o caer en manos de otro programa que escuche en el mismo puerto loopback. Sin PKCE, quien tenga el código lo canjea. Con PKCE necesita además el `code_verifier`, que nunca pasó por el navegador: el cliente lo guardó en memoria y lo manda solo en el paso 8, directo al servidor.

Por qué solo `S256` y no `plain`: con `plain`, el challenge **es** el verifier, así que aparece en la URL de `/authorize` y se puede robar igual que el código. La librería rechaza `plain` y también un challenge sin método, porque la RFC 7636 dice que la ausencia de método significa `plain`.

### state, iss y resource
- **`state`**: valor aleatorio del cliente. El servidor lo devuelve tal cual y el cliente comprueba que es el que mandó. Evita que un atacante le meta al cliente un código de otra sesión.
- **`iss`** (RFC 9207): dice qué servidor emitió el código. Un cliente conectado a varios servidores de autorización no se confunde y no canjea el código en el equivocado (el ataque de «mix-up»).
- **`resource`** (RFC 8707): la URL del servidor MCP para el que se pide el token. La especificación obliga al cliente a mandarlo. Un detalle de esta librería: ignora el valor que llega y usa siempre su opción `resource`, o sea `{PUBLIC_URL}/mcp`. Por eso el `aud` del token siempre es nuestro `/mcp`. Impacto y alternativas: [«Limitaciones conocidas de la librería»](README.md#limitaciones-conocidas-de-la-librería), punto 3.

### Por qué la app es servidor de autorización y GitHub solo identidad
- **Audiencia.** Un token de GitHub está hecho para la API de GitHub. La especificación de MCP prohíbe aceptar tokens que no fueron emitidos para el propio servidor, y prohíbe reenviarlos («token passthrough»).
- **Registro.** Claude necesita registrarse solo en `/register`. En GitHub, una OAuth App se registra a mano en la web.
- **Control.** Nosotros decidimos cuánto dura el token, qué audiencia lleva y qué datos del usuario incluye.
- **Costo por request.** Validar nuestro JWT es una cuenta local con `JWT_SECRET`. No hay que llamar a GitHub en cada `POST /mcp`.

La alternativa es un servidor de autorización externo (Auth0, Keycloak, Entra ID). `@rekog/mcp-nest` lo soporta. Ganas revocación, MFA y un panel de usuarios, a cambio de otro servicio que operar o pagar.

### El refresh
Con `offline_access` en la metadata, Claude pide también un refresh token (dura 30 días). Según su documentación, refresca cuando recibe un `401` y también hasta 5 minutos antes de que venza el access token. El refresh token de esta librería es un JWT sin estado: en cada refresh entrega uno nuevo, pero el anterior sigue sirviendo hasta que vence. No hay lista de revocación. Qué se puede cortar igual: [«Limitaciones conocidas de la librería»](README.md#limitaciones-conocidas-de-la-librería), punto 4.

### Errores típicos
- **401 sin `WWW-Authenticate`.** Claude no descubre el login y muestra «Couldn't reach the MCP server».
- **`400 Invalid redirect_uri`** en `/authorize`: el `redirect_uri` no es exactamente uno de los registrados.
- **`400 Invalid PKCE verification`** en `/token`: el `code_verifier` no corresponde al challenge.
- **`400 Authorization code has expired`**: pasaron más de 10 minutos entre el login y el canje.

### Para leer más
- https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
- https://datatracker.ietf.org/doc/html/rfc7636
- https://datatracker.ietf.org/doc/html/rfc9728
- https://claude.com/docs/connectors/building/authentication
