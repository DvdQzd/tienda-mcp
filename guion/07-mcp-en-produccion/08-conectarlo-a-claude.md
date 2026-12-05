# 7.8 Conectarlo a Claude

> Módulo 7 · MCP en producción · 10 min · código: rama `modulo-07`

**Objetivo:** desplegar el servidor, conectarlo a Claude como conector personalizado y ver las herramientas según el rol.

## Antes de grabar
- Código de `modulo-07` desplegado en la plataforma que prefieras (el código menciona Railway, Render y Fly), con un Postgres que tenga `vector` y `unaccent` y un Redis. Health check de la plataforma apuntando a `/salud`.
- **Una segunda OAuth App de GitHub para producción**, con callback `https://<tu-dominio>/callback` (así el secreto de producción no se comparte con el de tu máquina).
- Variables en la plataforma: `PUBLIC_URL=https://<tu-dominio>` (sin `/` al final), `GITHUB_CLIENT_ID` y `GITHUB_CLIENT_SECRET` de la app de producción, un `JWT_SECRET` nuevo, `EQUIPO_GITHUB`, `OAUTH_STORE=postgres`, `DATABASE_URL`, `REDIS_URL` y el proveedor de IA que uses.
- Plan B sin plataforma: la imagen o `npm run start:dev` local con `cloudflared tunnel --url http://localhost:3000`, `PUBLIC_URL` = la URL del túnel y la callback de la OAuth App apuntando a ella. La URL cambia en cada ejecución: hay que actualizar las dos cosas cada vez.
- Dos cuentas de GitHub: una que esté en `EQUIPO_GITHUB` y una que no. Claude (web o escritorio) con plan pago, sin el conector de 7.1.
- **Verificar al grabar:** los nombres de los menús de Claude, si pide confirmación antes de `ajustar_stock`, cómo muestra el resource y el prompt, y la pantalla de consentimiento. Nada de esto se probó contra GitHub real.

## En pantalla
1. `curl -s https://<tu-dominio>/salud` → `{"estado":"ok",...}`. `curl -s https://<tu-dominio>/.well-known/oauth-protected-resource` → `resource` es `https://<tu-dominio>/mcp`, con `https`.
2. Claude → configuración de conectores → agregar conector personalizado → URL `https://<tu-dominio>/mcp` (exacta, la misma que publica la metadata).
3. «Conectar»: se abre el login de GitHub con la cuenta que **no** es del equipo → autorizar la OAuth App → la pantalla de consentimiento de nuestro servidor muestra el cliente (Claude) y el dominio al que vuelve → aprobar → vuelta a Claude, conector conectado.
4. Herramientas del conector: `buscar_productos`, `consultar_stock`, `productos_stock_bajo`, `recomendar_productos` y `buscar_politicas`. No está `ajustar_stock`. Preguntar «¿qué poleras negras hay en talla M?».
5. Adjuntar el resource «Política de la tienda» (`politica://despacho`) desde el menú «+». Elegir el prompt `responder_cliente` con «¿Llega a Arica?».
6. Desconectar el conector, cerrar sesión en GitHub en el navegador (si no, GitHub entra solo con la cuenta anterior) y volver a conectar con la cuenta del equipo. Ahora aparece `ajustar_stock`. Pedir «suma 5 unidades a POL-NEG-M, llegó mercadería»: Claude pide confirmación (por `destructiveHint`) y después la ejecuta. Comprobar con `curl -s https://<tu-dominio>/productos/POL-NEG-M`.
7. Claude Code:
   ```bash
   claude mcp add --transport http tienda https://<tu-dominio>/mcp
   ```
   Dentro de Claude Code, `/mcp` para iniciar sesión con GitHub.

## Decir sí o sí
- El usuario solo pega una URL. El registro del cliente, el login y el token los resuelve el estándar, sin que configuremos nada en Claude.
- La URL que se pega tiene que ser exactamente `{PUBLIC_URL}/mcp`: es el `resource` de la metadata y la audiencia de los tokens.
- Una OAuth App por entorno: la de localhost y la de producción tienen callback distinta. El `JWT_SECRET` de producción tampoco se reutiliza.
- Lo que ve cada cuenta lo decide el servidor, no Claude: la misma pregunta con dos cuentas muestra herramientas distintas.
- Con `OAUTH_STORE=postgres`, un redeploy no obliga a nadie a reconectar.

## Cierre
- Claude responde con datos de la tienda y `ajustar_stock` aparece solo con la cuenta del equipo. Probar esto a mano en cada cambio no escala: en la próxima lección lo automatizamos con tests, sin pasar por GitHub.

## A fondo

### Qué hace Claude cuando pegas la URL
La documentación de conectores de Claude describe el flujo desde su lado, y calza con lo que publica nuestro servidor:

1. Manda una request a `https://<tu-dominio>/mcp` sin token y espera un `401` con `WWW-Authenticate: Bearer resource_metadata="…"`. Un `WWW-Authenticate` en una respuesta `200` lo ignora.
2. Lee la metadata del recurso y exige que `resource` sea **igual** a la URL que pegaste, incluida la ruta `/mcp`. Usa solo el primer valor de `authorization_servers`.
3. Lee la metadata del servidor de autorización. Como no anunciamos `client_id_metadata_document_supported`, usa registro dinámico en `/register`.
4. Abre el navegador con PKCE `S256`. Como nuestra metadata lista `offline_access` en `scopes_supported`, lo agrega al `scope` para recibir refresh token.
5. Al final del login, GitHub vuelve a nuestro `/callback`, nosotros mostramos el consentimiento y redirigimos a `https://claude.ai/api/mcp/auth_callback`. Por eso la pantalla de consentimiento muestra `claude.ai` como dominio de vuelta. Ese es el valor esperado: si ves otro dominio, no apruebes.
6. Canjea el código en `/token` como formulario.

Claude web, escritorio, móvil y Cowork comparten esa callback. Claude Code no: usa una redirección loopback con un puerto que cambia en cada sesión, como `http://localhost:3118/callback`. Nuestra librería acepta cualquier puerto cuando el host es `localhost`, `127.0.0.1` o `[::1]`, y exige coincidencia exacta en todo lo demás.

### Tiempos y refresh
Según la misma documentación, Claude espera hasta 10 segundos a los endpoints de metadata, registro y token, y hasta 30 segundos a un refresh. Nuestros endpoints responden rápido salvo `/callback`, que espera a GitHub, pero ese paso lo vive el navegador, no Claude.

Claude refresca el token cuando recibe un `401` y también hasta 5 minutos antes de que venza. Con nuestro access token de 1 día, eso pasa una vez al día por usuario, sin que la persona lo note, mientras el refresh token (30 días) siga vigente y el cliente siga registrado.

### Por qué la URL tiene que ser exacta
`https://<tu-dominio>/mcp` aparece en tres lugares que tienen que coincidir:
- la URL que pegas en Claude;
- el `resource` de `/.well-known/oauth-protected-resource`;
- el `aud` de cada token, que el guard compara carácter por carácter.

Si pegas `https://<tu-dominio>/mcp/` (con barra) o `http://`, Claude rechaza la metadata en el paso 2. Si cambias `PUBLIC_URL` después, los tokens viejos dejan de servir: su `iss` y su `aud` ya no calzan.

### Una OAuth App y un JWT_SECRET por entorno
Los tokens locales llevan `aud: http://localhost:3000/mcp`, así que no pasarían el guard de producción aunque compartieras el secreto. El problema es otro: con el `JWT_SECRET` de producción en tu `.env`, cualquiera que lea ese archivo puede **firmar** un token de producción con el `username` que quiera, incluido uno de `EQUIPO_GITHUB`. Separar secretos limita el daño de un `.env` filtrado.

### Dos cuentas, dos vistas
Lo que ve cada cuenta lo decide el servidor en cada request. Al cambiar de cuenta pasa esto:
- GitHub pide autorizar la OAuth App la primera vez que la usa esa cuenta.
- El consentimiento se recuerda por usuario y cliente, así que la cuenta nueva lo ve de nuevo.
- El guard compara el `username` de la cuenta del equipo con `EQUIPO_GITHUB` y le da el rol.

Nuestro servidor no tiene endpoint de revocación ni lista de tokens: desconectar el conector no invalida nada en el servidor, y un token copiado sigue sirviendo hasta su `exp`. Si necesitas cortar a todos de golpe, cambia `JWT_SECRET` y reinicia. Opciones más finas: [«Limitaciones conocidas de la librería»](README.md#limitaciones-conocidas-de-la-librería), punto 4.

### El plan B con túnel
`cloudflared tunnel --url` cambia de subdominio cada vez. Cada ejecución obliga a actualizar `PUBLIC_URL`, la callback de la OAuth App y el conector en Claude. Los tokens emitidos con la URL anterior dejan de servir por el `iss`. Para una grabación sirve; para algo que dure, usa un dominio fijo.

### Errores típicos
- **«Couldn't reach the MCP server»**: Claude no encontró la metadata. Revisa que `POST /mcp` sin token dé `401` con el header, y que `/.well-known/oauth-protected-resource` responda por `https`.
- **La metadata dice `http://` o `localhost`**: `PUBLIC_URL` mal puesta en la plataforma.
- **GitHub muestra `redirect_uri_mismatch`**: la callback de la OAuth App de producción no es `https://<tu-dominio>/callback`.
- **Entra con la cuenta equivocada**: el navegador tiene abierta la sesión de GitHub de la otra cuenta.

### Para leer más
- https://claude.com/docs/connectors/building/authentication
- https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
