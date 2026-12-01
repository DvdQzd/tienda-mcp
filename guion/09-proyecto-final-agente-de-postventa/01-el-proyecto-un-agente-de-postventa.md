# 9.1 El proyecto: un agente de postventa

> Módulo 9 · Proyecto final: agente de postventa · 6 min · código: rama `modulo-09`

**Objetivo:** mostrar qué se va a construir, qué se reutiliza del curso y cuál es la regla del módulo.

## Antes de grabar
- Estado de partida: rama `modulo-08` (de aquí parte el módulo). No hace falta levantar nada.
- Abiertos: el `README.md` de este módulo (diagrama), `docs/politicas/cambios-y-devoluciones.md` y el explorador de archivos en `src/`.

## En pantalla
1. El diagrama del README: fila del cliente (pedido + correo → agente → `solicitar_postventa` → `reglas.ts` decide → solicitud pendiente) y fila del equipo (persona resuelve → aprobada o rechazada → cola `notificaciones` → plantilla → correo).
2. `docs/politicas/cambios-y-devoluciones.md`: 30 días corridos para cambios, 10 para devoluciones, ofertas sin devolución de dinero, fallas siempre. «Esto es lo que vamos a convertir en código».
3. Lo que se reutiliza, abriendo cada carpeta un segundo:
   - `src/llm/llm.service.ts`: trazas y presupuesto diario.
   - `src/conversaciones/`: la memoria.
   - `buscar_politicas` (`src/documentos/documentos.herramientas.ts`): RAG sobre las políticas.
   - `src/colas/colas.module.ts`: BullMQ.
   - `src/mcp/mcp-acceso.guard.ts`: OAuth con GitHub y el rol `equipo`.
   - `ThrottlerGuard`: límite por IP.
   - `src/evals/`: casos, red team y juez.
4. Lo nuevo, como lista de archivos que vamos a crear en `src/postventa/`: entidades, `reglas.ts`, service, herramientas, agente, controlador, MCP y worker de avisos.

## Decir sí o sí
- El proyecto final no agrega tecnología nueva: junta lo del curso en un caso real. Lo único nuevo es el dominio (pedidos y solicitudes).
- La regla de todo el módulo: el modelo conversa y explica; el código verifica, decide y registra; donde hay riesgo, decide una persona.
- Es un segundo agente, separado del asistente de la tienda: un agente por trabajo.

## Cierre
- No hay código nuevo todavía: `npx tsc --noEmit` sigue sin errores en `modulo-08`.
- «Partimos por lo más aburrido y lo más importante: los pedidos en la base».
