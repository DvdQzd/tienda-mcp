# 9.8 El equipo resuelve desde Claude

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

- **En pantalla:** `postventa.mcp.ts` con `@ToolRoles` y `McpContext.getUser()`. Demo en Claude: «¿qué solicitudes hay pendientes?» y «aprueba la de Ana con la nota…», y después la columna `resuelta_por` con el usuario de GitHub. Mostrar también el endpoint REST con la clave del equipo.
- **Decir sí o sí:** queda registrado quién resolvió según el token, no según lo que diga el modelo. El `UPDATE … WHERE estado = 'pendiente'` impide que dos personas resuelvan la misma solicitud: la segunda recibe un error claro.
