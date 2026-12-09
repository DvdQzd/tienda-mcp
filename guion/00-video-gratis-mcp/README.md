# Video gratis · Tu API NestJS como servidor MCP

Al terminar, la API REST de la tienda también es un servidor MCP: tres tools de solo lectura que llaman al mismo `ProductosService` del controlador REST, en el mismo puerto 3000, probadas con el MCP Inspector y con Claude Code. Código de partida: rama `inicio`. Código final: rama `video-mcp` (sin tests: llegan en el módulo 2). Duración total: unos 32 minutos, en un solo video.

| Parte | Duración | Objetivo |
| --- | --- | --- |
| [1 Qué es MCP y qué vamos a construir](01-que-es-mcp.md) | 6 min | Ver la API de partida y entender MCP como una segunda puerta al mismo service |
| [2 El servidor MCP](02-el-servidor-mcp.md) | 8 min | Instalar la librería y montar `/mcp` en el mismo puerto que REST |
| [3 Las tres tools](03-las-tres-tools.md) | 10 min | Escribir las tools sobre los métodos que ya existían y manejar sus errores |
| [4 Probarlo con el Inspector y Claude](04-probarlo.md) | 8 min | Ver el protocolo en el Inspector, usarlo desde Claude Code y cerrar con lo que falta |

Lo nuevo respecto de `inicio` (`git diff inicio..video-mcp`): `src/productos/productos.mcp.ts`, `McpStrategy` en `src/app.module.ts`, cuatro líneas en `src/main.ts`, el script `inspector` y seis dependencias en `package.json`.

Las láminas de apoyo están en `guion/presentaciones/video-mcp/`.

## Diagrama: dos puertas, un solo service

```mermaid
flowchart LR
  curl["curl o navegador<br/>(una persona)"] -->|"GET /productos"| rest["ProductosController<br/>REST"]
  cliente["Inspector, Claude Code o Claude<br/>(un modelo)"] -->|"POST /mcp"| mcp["ProductosMcp<br/>3 tools de solo lectura"]
  rest --> service["ProductosService<br/>7 productos en memoria"]
  mcp --> service
```

## Diagrama: qué viaja por `/mcp`

```mermaid
sequenceDiagram
  participant C as Cliente MCP (aquí vive el modelo)
  participant S as tienda-mcp (POST /mcp)
  participant P as ProductosService
  C->>S: initialize
  S-->>C: capacidades del servidor
  C->>S: tools/list
  S-->>C: 3 tools con name, description e inputSchema
  C->>S: tools/call productos_stock_bajo { umbral: 5 }
  S->>P: stockBajo(5)
  P-->>S: 3 productos
  S-->>C: content (texto con el JSON)
```

Prerrequisitos: saber NestJS a nivel de controladores, services y módulos. No hace falta API key, base de datos ni Docker.

## Conceptos del video

- **MCP (Model Context Protocol):** un protocolo estándar para que un modelo descubra y llame las herramientas de un servidor. Parte 1.
- **El modelo vive en el cliente:** el servidor MCP no llama a ningún modelo; describe sus tools y las ejecuta cuando el cliente se lo pide. Parte 1.
- **Dos puertas, un service:** REST y MCP llaman a los mismos métodos de `ProductosService`, así que no hay lógica duplicada. Parte 1.
- **`McpStrategy` y `StreamableHttpTransport`:** la configuración del servidor MCP, que expone `POST /mcp` sin sesión. Parte 2.
- **Aplicación híbrida:** una app HTTP de Nest con un microservicio conectado; el orden `startAllMicroservices()` antes de `listen()` monta `/mcp` antes del 404 de Nest. Parte 2.
- **`@Tool` y `@Payload()`:** una tool es un método con nombre, descripción, schema de Zod y anotaciones; los argumentos llegan validados con `@Payload()`. Parte 3.
- **Error de protocolo y error de ejecución:** un pedido mal formado responde un error JSON-RPC; una tool que corre y falla responde `isError: true` con un texto para el modelo. Parte 3.
- **`readOnlyHint`:** marca que la tool solo lee. Es una pista para el cliente, no una barrera. Parte 3.
- **MCP Inspector:** la herramienta para ver `tools/list` y `tools/call` sin un modelo de por medio. Parte 4.
- **Sin login:** este servidor no tiene autenticación; solo se expone con datos de prueba. El login con GitHub está en el módulo 7. Parte 4.
