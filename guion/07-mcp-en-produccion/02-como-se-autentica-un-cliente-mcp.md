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
