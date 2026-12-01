# Módulo 8 · Observabilidad, evals y seguridad

Al terminar, cada llamada al modelo deja una traza con su request id, costo y duración (sin datos personales), el equipo tiene un resumen en `/observabilidad`, hay un set de evals con casos de red team que se corre con `npm run evals`, los ajustes de stock esperan la aprobación de una persona y el asistente tiene un límite de preguntas por minuto y por IP. Punto de partida: rama `modulo-07`. Código final: rama `modulo-08`, con 107 tests pasando (36 nuevos). Duración total: unos 91 minutos.

**Aprobación humana antes de ajustar stock.**

```mermaid
sequenceDiagram
  autonumber
  participant E as Equipo
  participant A as /asistente/chat
  participant M as Modelo
  E->>A: «Llegaron 10 POL-NEG-M» (con x-staff-key)
  A->>M: conversación + herramientas
  M-->>A: llama a ajustar_stock
  A-->>E: estado esperando_aprobacion + pendientes
  Note over E,A: el stock no cambia
  E->>A: aprobaciones con aprobar = true (todas las pendientes juntas)
  A->>A: la API ejecuta ajustar_stock
  A->>M: resultado al modelo
  M-->>A: «Listo: quedó con 13»
  A-->>E: respuesta final (estado completa)
```

Entre los pasos 4 y 5 el stock no cambia: la conversación queda guardada con la solicitud pendiente. En el paso 5 la API revisa que la aprobación venga con la clave del equipo (si no, 403) y que cada solicitud exista, nadie la haya respondido y vengan todas las pendientes (si no, 409). El ajuste queda registrado en `ajustes_stock` con el id de la llamada, así que la misma llamada nunca suma dos veces. Si el equipo rechaza, en el paso 6 la herramienta no se ejecuta y el modelo recibe el motivo en vez del resultado. En las tareas en segundo plano no hay paso 4: la herramienta se rechaza sola.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [8.1 Qué pasa cuando nadie mira](01-que-pasa-cuando-nadie-mira.md) | 5 min | Las tres preguntas para operar un asistente |
| [8.2 Una traza por llamada al modelo](02-una-traza-por-llamada-al-modelo.md) | 12 min | `trazas_llm` y el request id que une todo |
| [8.3 Cuánto cuesta y cuánto tarda](03-cuanto-cuesta-y-cuanto-tarda.md) | 8 min | Precio por token y `/observabilidad/resumen` |
| [8.4 Datos personales fuera de las trazas](04-datos-personales-fuera-de-las-trazas.md) | 6 min | Redactar y guardar poco |
| [8.5 Evals: casos que sabemos juzgar](05-evals-casos-que-sabemos-juzgar.md) | 12 min | Políticas, filtros y agente con revisiones con nombre |
| [8.6 Un modelo que evalúa a otro](06-un-modelo-que-evalua-a-otro.md) | 8 min | LLM como juez y sus límites |
| [8.7 Inyección de prompts](07-inyeccion-de-prompts.md) | 12 min | Por qué la defensa es la arquitectura y no un filtro |
| [8.8 Una persona antes de cambiar datos](08-una-persona-antes-de-cambiar-datos.md) | 14 min | Aprobar o rechazar todo junto, una sola vez, con ajustes idempotentes |
| [8.9 Límites contra el abuso](09-limites-contra-el-abuso.md) | 6 min | Un solo contador por IP para todo lo que usa el modelo |
| [8.10 Tests del módulo](10-tests-del-modulo.md) | 8 min | Mecanismo con modelos falsos, calidad con evals |

## Para grabar
- Se puede grabar con `AI_PROVIDER=mock` en 8.1–8.4, 8.5 (salvo el paso 7, que repite los evals con el modelo real), 8.9 y 8.10. Las lecciones 8.6, 8.7 (paso en vivo y evals de red team) y 8.8 necesitan un proveedor real.
- Siempre con `docker compose up -d`: las trazas van a Postgres, y los evals y los tests levantan la app completa (Redis incluido).
- Para los `curl` con clave: `export STAFF_API_KEY=...` con el mismo valor del `.env` (16 caracteres o más).
