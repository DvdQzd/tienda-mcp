# 7.1 Qué falta para producción

> Módulo 7 · MCP en producción · 5 min · código: rama `modulo-07`

**Objetivo:** entender por qué el servidor MCP que tenemos no se puede publicar tal cual.

## Antes de grabar
- Rama `modulo-06`, `docker compose up -d`, `.env` con `AI_PROVIDER=mock`.
- `npm run start:dev` corriendo y, en otra terminal, `cloudflared tunnel --url http://localhost:3000` (como en el README, «Claude como conector personalizado»).
- Claude (web o escritorio, plan pago) con `https://<subdominio>.trycloudflare.com/mcp` agregado como conector personalizado. Si no, el MCP Inspector (`npm run inspector`) apuntando a esa URL.
- Abiertos: `src/productos/productos.mcp.ts` y `src/common/acceso.service.ts`.

## En pantalla
1. La URL del túnel en la terminal. En Claude: «¿qué polerones hay en talla M?». Responde con el catálogo y nadie pidió login.
2. La lista de herramientas del conector: cinco de lectura y ninguna que escriba.
3. `src/productos/productos.mcp.ts`, el comentario de arriba: «Por ahora solo lectura: ajustar_stock llega a MCP cuando tenga auth (módulo 7)».
4. `src/common/acceso.service.ts`: en REST y en el chat, el equipo se identifica con una clave compartida (`x-staff-key`). En `src/productos/productos.controller.ts`, `crear` y `actualizar` la reciben con `@Headers('x-staff-key')` y llaman a `soloEquipo()`.
5. Cortar el túnel con Ctrl+C.
6. Lámina con el plan del módulo: login con GitHub (7.2 a 7.4), roles (7.5), resources y prompts (7.6), deploy (7.7), Claude (7.8) y tests (7.9).

## Decir sí o sí
- Cualquiera que tenga la URL usa el servidor. Con herramientas de lectura sobre datos de prueba da lo mismo. Con una herramienta que cambia el stock, no.
- Una clave compartida no dice *quién* hizo un cambio, y si se filtra la tiene cualquiera. Para darle `ajustar_stock` a alguien necesitamos saber quién es.
- La especificación de MCP ya define cómo autenticar: OAuth 2.1. Claude y los demás clientes lo implementan. No hay que inventar nada, hay que cumplir el estándar.

## Cierre
- No hay código nuevo: seguimos en `modulo-06`. En la próxima lección vemos, paso a paso, cómo un cliente como Claude consigue un token.

## A fondo

### Qué significa hoy que /mcp esté "abierto"
En `modulo-06`, el `StreamableHttpTransport` se monta solo sobre el adaptador HTTP de Express (el log dice «MCP streamable-http transport mounted at /mcp»). Esa ruta queda fuera del pipeline de Nest: no corre ningún guard, interceptor ni filtro. Cualquier `POST /mcp` con un JSON-RPC válido llega directo a las herramientas.

Con el túnel de `cloudflared`, «cualquiera» es literal: quien tenga la URL `https://<subdominio>.trycloudflare.com/mcp` puede mandar `tools/list` y `tools/call`. Hoy eso expone el catálogo, el stock y las políticas. Además cuesta plata si usas un proveedor real de embeddings: `buscar_politicas` y `recomendar_productos` vectorizan la pregunta en cada llamada.

### Autenticación y autorización no son lo mismo
- **Autenticación** responde «¿quién eres?». En este módulo la resuelve OAuth: el usuario entra con GitHub y el servidor le entrega un token firmado.
- **Autorización** responde «¿qué puedes hacer?». La resuelven `EQUIPO_GITHUB`, el guard `McpAccesoGuard` y el decorador `@ToolRoles` (7.5).

Las dos hacen falta. Con solo autenticación, cualquier persona con cuenta de GitHub podría ajustar stock. Con solo autorización no hay a quién darle el permiso.

### Por qué la clave compartida no sirve para MCP
`AccesoService.esEquipo()` compara el header `x-staff-key` con `STAFF_API_KEY`. Lo hace bien: hashea las dos claves con SHA-256 y las compara con `timingSafeEqual`, así el tiempo de respuesta no revela cuántos caracteres acertaste. El problema no es la comparación, es el modelo:

- Todos usan la misma clave. El log de un ajuste no puede decir quién lo hizo.
- Si se filtra, hay que cambiarla y avisarle a todo el equipo.
- No hay forma de sacar a una sola persona.

La documentación de conectores de Claude dice lo mismo sobre las credenciales fijas en headers: son de la organización, no de una persona, y no sirven para identificar quién llama. Para eso recomiendan OAuth.

### Qué dice la especificación de MCP
La página de autorización de MCP define el flujo para transportes HTTP. La autorización es opcional, pero si la implementas sobre HTTP, la especificación dice que conviene seguir ese estándar. Para servidores locales por STDIO dice lo contrario: no usar OAuth y leer las credenciales del entorno. Nuestro servidor es HTTP y público, así que va con OAuth 2.1.

Seguir el estándar tiene una ventaja práctica: Claude, Claude Code y el Inspector ya saben hacer el flujo. Si inventaras un esquema propio, ningún cliente sabría usarlo.

### El mapa de lo que falta
1. Saber quién llama: login con GitHub y tokens propios (7.2 y 7.3).
2. Exigir el token antes de llegar a una herramienta (7.4).
3. Decidir qué ve cada usuario (7.5).
4. Completar el servidor con resources y prompts (7.6).
5. Vivir detrás de un proxy con `https`, responder un health check, apagarse en orden y no perder los clientes registrados al reiniciar (7.7).
6. Probarlo con el cliente real (7.8) y con tests que no dependan de GitHub (7.9).

### Errores típicos
- **El túnel cambió de URL.** `cloudflared tunnel --url` entrega un subdominio nuevo en cada ejecución. El conector de Claude queda apuntando al viejo y falla al conectar.
- **El túnel quedó abierto.** Mientras corre, el servidor sin autenticación es público. Ciérralo al terminar la demo.

### Para leer más
- https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
- https://claude.com/docs/connectors/building/authentication
