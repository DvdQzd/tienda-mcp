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

## A fondo

### Dónde vive el estado
El cambio de fondo del módulo es mover el estado fuera del proceso de Node. Un proceso de la app es efímero: un deploy, un Ctrl+C o el reinicio del modo watch lo terminan en cualquier momento. Todo lo que solo vive en su memoria se pierde.

Hoy, al partir de `modulo-05b`, hay tres cosas que viven solo en el proceso:
- La conversación: no vive en ninguna parte. Cada `POST /asistente/chat` arma un único mensaje con la pregunta y lo olvida al responder.
- La vectorización pendiente: el `@OnEvent(EVENTO_TEXTO_CAMBIADO)` corre en el mismo proceso. Si el proveedor de embeddings falla, se deja un warning y nada más. Si el proceso muere entre el `PATCH` y la llamada al proveedor, nadie se entera.
- El trabajo en curso de un pedido largo: la conexión HTTP del cliente. Si se corta, se pierde la respuesta.

Al terminar el módulo, cada cosa tiene un lugar durable:
- Postgres guarda la memoria (tablas `conversaciones` y `mensajes`) y el gasto del día (tabla `uso_diario`).
- Redis guarda los trabajos pendientes, en curso y terminados de las colas `vectorizacion` y `tareas-agente`.
- El proceso de Node queda sin nada que no se pueda reconstruir.

### Síncrono contra asíncrono
`POST /asistente/chat` es síncrono: el cliente espera con la conexión abierta mientras el modelo da hasta 5 vueltas de herramientas, con un tope de 60 segundos. Para una pregunta corta está bien. Para "revisa el stock bajo y arma un resumen para reponer" no: son varios pasos, cada uno con su latencia, y los proxies, balanceadores y navegadores cortan conexiones largas.

La alternativa es el patrón de trabajo en segundo plano: la API registra el pedido, responde al tiro con un id (`202 Accepted`) y otro componente, el worker, hace el trabajo. El cliente consulta el estado cuando quiere. Eso es la 6.4.

### Por qué un agente pide más cuidado que otra integración
Las herramientas son las mismas que para cualquier API externa lenta: colas, reintentos, persistencia y límites. Lo que cambia son dos cosas.

La primera es el costo. Cada llamada al modelo se cobra por tokens de entrada y de salida. La entrada incluye las instrucciones, la definición de las herramientas y todo el historial que mandas. Con memoria, cada pregunta nueva vuelve a pagar las anteriores. Por eso la 6.7 compacta el historial y la 6.8 pone un tope diario.

La segunda es que el agente tiene efectos. Con la clave del equipo, el modelo puede llamar a `ajustar_stock`. Reintentar a ciegas un trabajo que ya cambió datos puede repetir el cambio. La vectorización no tiene ese problema: calcular dos veces el vector de `LIN-BEI-M` deja la fila igual. Esa diferencia, entre trabajo idempotente y no idempotente, decide la configuración de cada cola en la 6.3 y la 6.5.

### Qué garantiza una cola y qué no
BullMQ guarda cada trabajo (un job) en Redis antes de que alguien lo procese. Si el worker muere, el job sigue ahí y otro worker lo puede retomar. Esa garantía se llama "at least once" (al menos una vez): el trabajo no se pierde, pero puede correr más de una vez.

Una cola no garantiza "exactly once" (exactamente una vez) cuando el trabajo toca un sistema externo. Nadie puede saber si el proceso murió justo antes o justo después de escribir en la base. Por eso la idempotencia es responsabilidad de tu código, no de la cola. La 6.5 lo ve a fondo.

### Errores típicos que este módulo resuelve
- El cliente recibe un `504` o un timeout del proxy en una pregunta de varios pasos. Causa: la conexión síncrona dura más que el límite del proxy.
- Un producto editado no aparece en `/productos/recomendar` hasta reiniciar con `VECTORIZAR_AL_ARRANCAR=true`. Causa: la vectorización en memoria falló y nadie la reintentó. En el log se ve el warning del `@OnEvent`.
- "¿Y en talla L?" recibe una respuesta sin contexto. Causa: el modelo no tiene memoria propia y la app no le manda nada anterior.

### Para leer más
- https://docs.bullmq.io/guide/going-to-production
- https://docs.nestjs.com/techniques/queues
