# 6.1 Qué cambia en producción

> Módulo 6 · Agentes en producción · 6 min · código: rama `modulo-06`

**Objetivo:** ver qué deja abierto el asistente tal como quedó y qué lección del módulo resuelve cada cosa.

## Antes de grabar
- Estado de partida: rama `modulo-05b`.
- `docker compose up -d` (Postgres) y `npm run start:dev`.
- `.env` con un proveedor real (`AI_PROVIDER`, `AI_MODEL` y su API key) si se hace la demo del paso 2. Con `mock` no se nota que el asistente se olvida de todo, porque igual responde un eco.
- Abiertos: `src/asistente/asistente.controller.ts` (método `chat`) y `src/productos/productos-vectorizacion.service.ts` (el `@OnEvent`).

## En pantalla
1. Una lámina (o un comentario en el editor) con los cinco problemas y la lección que resuelve cada uno:
   - Una pregunta de varios pasos deja al cliente esperando con la conexión abierta → 6.4.
   - Si el proveedor de embeddings se cae por más de unos segundos, la vectorización del 5b se pierde y el producto queda pendiente hasta el próximo backfill → 6.3.
   - Un agente que escribe no se puede reintentar a ciegas → 6.5.
   - El asistente no recuerda la pregunta anterior → 6.6 y 6.7.
   - Nadie controla cuánto se gasta → 6.8.
2. Demo opcional (con proveedor real): dos `POST /asistente/chat` seguidos.
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -d '{"pregunta":"¿Tienen polerones grises?"}'
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -d '{"pregunta":"¿Y en talla L?"}'
   ```
   La segunda respuesta no sabe de qué producto se habla.
3. Mostrar el `chat` del controlador: cada request arma un único mensaje con la pregunta, sin nada de antes.
4. Mostrar el `@OnEvent` del 5b: vectoriza en el mismo proceso y, si falla, solo deja un warning.

## Decir sí o sí
- Un agente es código que llama a un servicio externo lento, caro y que a veces falla. Se maneja con las mismas herramientas que cualquier integración seria: colas, reintentos, persistencia y límites.
- Nada de esto es exclusivo de la IA. Lo nuevo es que cada llamada cuesta plata y que el agente puede cambiar datos.

## Cierre
- Sin cambios de código en esta lección.
- "Para todo esto necesitamos colas. En la siguiente levantamos Redis y BullMQ."
