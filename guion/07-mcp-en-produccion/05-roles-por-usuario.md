# 7.5 Roles por usuario

> Módulo 7 · MCP en producción · 10 min · código: rama `modulo-07`

- **En pantalla:** `McpAccesoGuard`, que asigna el rol `equipo` a los usuarios de `EQUIPO_GITHUB`, y `ajustar_stock` con `@ToolRoles(['equipo'])` y `destructiveHint: true`. Demo: con un usuario cualquiera la herramienta no aparece; con alguien del equipo aparece, y el cliente puede pedir confirmación antes de usarla (\`destructiveHint\` es una pista, no una garantía).
- **Decir sí o sí:** es la misma idea del módulo 4 (lo que no te corresponde ni siquiera aparece), ahora con usuarios reales. Falla cerrado: sin usuario no hay rol, así que en modo desarrollo `ajustar_stock` tampoco aparece. La API REST sigue con `x-staff-key`; el OAuth es del servidor MCP.
