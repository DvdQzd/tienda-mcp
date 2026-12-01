# Módulo 7 · MCP en producción

Al terminar, el servidor MCP exige login con GitHub (OAuth 2.1, con registro automático del cliente), cada usuario ve solo las herramientas de su rol, `ajustar_stock` llega a MCP solo para el equipo, hay resources y prompts, y la app está lista para desplegarse con Docker. Código final: rama `modulo-07`, con 68 tests pasando. Duración total: unos 85 minutos.

> **Diagrama:** flujo OAuth de un cliente MCP. _(Pendiente: versión en Mermaid.)_

Los pasos 1 a 8 ocurren una sola vez por usuario; después, cada llamada a `/mcp` lleva el token y el guard decide qué herramientas ve.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [7.1 Qué falta para producción](01-que-falta-para-produccion.md) | 5 min | Entender por qué un MCP abierto no se puede publicar |
| [7.2 Cómo se autentica un cliente MCP](02-como-se-autentica-un-cliente-mcp.md) | 10 min | Seguir el flujo OAuth paso a paso |
| [7.3 El servidor de autorización integrado](03-el-servidor-de-autorizacion-integrado.md) | 12 min | `McpAuthModule` con GitHub |
| [7.4 Proteger /mcp con un guard](04-proteger-mcp-con-un-guard.md) | 10 min | Montar la ruta MCP dentro del pipeline de Nest |
| [7.5 Roles por usuario](05-roles-por-usuario.md) | 10 min | `@ToolRoles` y herramientas visibles según quién eres |
| [7.6 Resources y prompts](06-resources-y-prompts.md) | 10 min | Las otras dos capacidades de MCP |
| [7.7 Preparar el deploy](07-preparar-el-deploy.md) | 12 min | Docker, proxy, salud y datos que sobreviven al reinicio |
| [7.8 Conectarlo a Claude](08-conectarlo-a-claude.md) | 8 min | El login y las herramientas desde el cliente real |
| [7.9 Tests de auth sin GitHub](09-tests-de-auth-sin-github.md) | 8 min | Emitir tokens de prueba y hablar MCP en los tests |
