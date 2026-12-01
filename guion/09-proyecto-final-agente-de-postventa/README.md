# Módulo 9 · Proyecto final: agente de postventa

Al terminar, el cliente consulta su pedido demostrando que es suyo, pide un cambio o una devolución, la política se aplica en el código, la solicitud queda pendiente, el equipo la resuelve desde Claude por MCP y el cliente recibe el aviso por una cola. Todo con trazas, límites y evals. Código final: rama `modulo-09`, con 114 tests pasando. Duración total: unos 90 minutos.

> **Diagrama:** flujo del agente de postventa. _(Pendiente: versión en Mermaid.)_

Las dos cajas destacadas son las que deciden: `reglas.ts` y una persona del equipo. El modelo conversa con el cliente y le explica, pero ninguna decisión depende de lo que responda.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [9.1 El proyecto: un agente de postventa](01-el-proyecto-un-agente-de-postventa.md) | 6 min | Qué se construye y qué se reutiliza |
| [9.2 Pedidos en la base](02-pedidos-en-la-base.md) | 10 min | Migración, entidades y pedidos de demo |
| [9.3 Verificar al cliente en el código](03-verificar-al-cliente-en-el-codigo.md) | 10 min | `consultar_pedido` con número y correo |
| [9.4 La política la decide el código](04-la-politica-la-decide-el-codigo.md) | 12 min | `reglas.ts` y sus casos borde |
| [9.5 Crear la solicitud](05-crear-la-solicitud.md) | 10 min | Pendiente, sin duplicados, con la razón si no corresponde |
| [9.6 El agente de postventa](06-el-agente-de-postventa.md) | 10 min | Instrucciones, tres herramientas y memoria |
| [9.7 Avisar al cliente en segundo plano](07-avisar-al-cliente-en-segundo-plano.md) | 8 min | Cola, plantillas y correos que no se duplican |
| [9.8 El equipo resuelve desde Claude](08-el-equipo-resuelve-desde-claude.md) | 10 min | MCP con roles y quién resolvió |
| [9.9 Evals y red team del agente](09-evals-y-red-team-del-agente.md) | 10 min | Casos de postventa y lectura de las trazas |
| [9.10 Cierre: antes de producción](10-cierre-antes-de-produccion.md) | 6 min | Lista de verificación y el patrón para otros dominios |
