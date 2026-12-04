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
