# tienda-mcp

API NestJS de una tienda (poleras y polerones) expuesta **al mismo tiempo** como API REST y como servidor MCP, usando [`@rekog/mcp-nest`](https://github.com/rekog-labs/MCP-Nest).

El estado inicial, solo con la API REST, está en la rama `inicio` (punto de partida del video). Esta rama, `video-mcp`, es cómo queda el código al terminar el video. El curso completo parte en la rama `modulo-01`.

La idea: el mismo `ProductosService` alimenta el controlador REST de siempre y las herramientas MCP. No se duplica lógica.

## Requisitos

- Node.js 22.22.3, 24.15 o superior (el piso de NestJS 12)

## Correr

```bash
npm install
npm run start:dev
```

- REST: http://localhost:3000/productos
- MCP: http://localhost:3000/mcp (Streamable HTTP, sin sesión)

## Herramientas MCP

| Tool | Qué hace |
| --- | --- |
| `buscar_productos` | Busca por nombre, color, talla, categoría o SKU (`texto` opcional) |
| `consultar_stock` | Stock y precio de un SKU exacto; devuelve `isError` si no existe |
| `productos_stock_bajo` | Productos con stock ≤ `umbral` (por defecto 5) |

Todas están marcadas como de solo lectura (`readOnlyHint: true`).

## Probarlo

**MCP Inspector**

```bash
npm run inspector
```

Elige transporte *Streamable HTTP* y la URL `http://localhost:3000/mcp`.

**Claude Code**

```bash
claude mcp add --transport http tienda http://localhost:3000/mcp
```

**Claude (web o escritorio) como conector personalizado**

Claude necesita una URL pública HTTPS. Para el demo, un túnel temporal:

```bash
cloudflared tunnel --url http://localhost:3000
```

Agrega `https://<subdominio>.trycloudflare.com/mcp` como conector personalizado en la configuración de conectores de Claude. Los conectores personalizados requieren un plan pago.

> **Ojo:** este demo no tiene autenticación. Cualquiera con la URL del túnel puede llamar las tools. Úsalo solo con datos de prueba y cierra el túnel al terminar. La autenticación (guards + OAuth) es el siguiente paso: está en el módulo 7 del curso.

## Estructura

```
src/
├── main.ts                      # REST + MCP en el mismo puerto
├── app.module.ts                # McpStrategy con StreamableHttpTransport
└── productos/
    ├── productos.service.ts     # lógica de negocio (compartida)
    ├── productos.controller.ts  # API REST
    └── productos.mcp.ts         # las mismas capacidades como tools MCP
```

Versiones probadas: NestJS 12.6, @rekog/mcp-nest 2.1, MCP SDK 2.4 (probado con clientes MCP 1.x y 2.x).
