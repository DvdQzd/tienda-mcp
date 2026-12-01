# 7.4 Proteger /mcp con un guard

> Módulo 7 · MCP en producción · 10 min · código: rama `modulo-07`

- **En pantalla:** `McpHttpController extends StreamableHttpController` con `@UseGuards(McpAccesoGuard)`, y los providers que crean una estrategia MCP por app.
- **Decir sí o sí:** por defecto el transporte monta `/mcp` por fuera del pipeline de Nest, sin guards. Al declarar el controlador, la ruta pasa a ser de Nest y el guard corre antes que cualquier herramienta. La estrategia deja de ser una constante del módulo: con un provider, cada app (y cada test) tiene la suya.
