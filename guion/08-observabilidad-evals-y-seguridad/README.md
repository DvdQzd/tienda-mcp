# Módulo 8 · Observabilidad, evals y seguridad

Al terminar, cada llamada al modelo deja una traza con su request id, costo y duración (sin datos personales), el equipo tiene un resumen en `/observabilidad`, hay un set de evals con casos de red team que se corre con `npm run evals`, los ajustes de stock esperan la aprobación de una persona y el asistente tiene un límite de preguntas por IP. Código final: rama `modulo-08`, con 96 tests pasando. Duración total: unos 90 minutos.

> **Diagrama:** aprobación humana antes de ajustar stock. _(Pendiente: versión en Mermaid.)_

Entre los pasos 4 y 5 el stock no cambia. Si el equipo rechaza, en el paso 6 la herramienta no se ejecuta y el modelo recibe el motivo en vez del resultado.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [8.1 Qué pasa cuando nadie mira](01-que-pasa-cuando-nadie-mira.md) | 5 min | Las tres preguntas para operar un asistente |
| [8.2 Una traza por llamada al modelo](02-una-traza-por-llamada-al-modelo.md) | 12 min | `trazas_llm` y el request id que une todo |
| [8.3 Cuánto cuesta y cuánto tarda](03-cuanto-cuesta-y-cuanto-tarda.md) | 8 min | Precio por token y `/observabilidad/resumen` |
| [8.4 Datos personales fuera de las trazas](04-datos-personales-fuera-de-las-trazas.md) | 6 min | Redactar y guardar poco |
| [8.5 Evals: casos que sabemos juzgar](05-evals-casos-que-sabemos-juzgar.md) | 12 min | Políticas, filtros y agente con revisiones con nombre |
| [8.6 Un modelo que evalúa a otro](06-un-modelo-que-evalua-a-otro.md) | 8 min | LLM como juez y sus límites |
| [8.7 Inyección de prompts](07-inyeccion-de-prompts.md) | 12 min | Por qué la defensa es la arquitectura y no un filtro |
| [8.8 Una persona antes de cambiar datos](08-una-persona-antes-de-cambiar-datos.md) | 12 min | Aprobar, rechazar y usar cada aprobación una sola vez |
| [8.9 Límites contra el abuso](09-limites-contra-el-abuso.md) | 6 min | Preguntas por minuto y por IP |
| [8.10 Tests del módulo](10-tests-del-modulo.md) | 8 min | Mecanismo con modelos falsos, calidad con evals |
