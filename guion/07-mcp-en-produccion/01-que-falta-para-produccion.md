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
