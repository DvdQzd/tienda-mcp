# 9.5 Crear la solicitud

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

**Objetivo:** que `solicitar()` verifique, evalúe y deje una sola solicitud pendiente por pedido, y que el agente tenga la herramienta `solicitar_postventa`.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.4, con `docker compose up -d`.
- `.env` con `AI_PROVIDER=mock` basta.
- Abiertos: `src/postventa/postventa.service.ts`, `src/colas/colas.module.ts`, `src/postventa/postventa.herramientas.ts`.

## En pantalla
1. En `src/colas/colas.module.ts`: `export const COLA_NOTIFICACIONES = 'notificaciones'` y sumarla a `BullModule.registerQueue`.
2. En `postventa.service.ts`: los tipos `EventoSolicitud`, `DatosNotificacion` y `NuevaSolicitud`, y en el constructor el repositorio de `SolicitudPostventa` y `@InjectQueue(COLA_NOTIFICACIONES)`.
3. Escribir `avisar(solicitudId, evento)`: encola `'enviar'` con ``jobId: `${solicitudId}-${evento}` ``, 3 intentos y backoff exponencial. «Quién procesa esta cola lo vemos en la 9.7; por ahora los avisos esperan en Redis».
4. Escribir `solicitar()` paso a paso:
   - `buscarPedido`; si no hay, `NotFoundException(PEDIDO_NO_ENCONTRADO)`.
   - `evaluarSolicitud` con `hoyEnChile()`; si no corresponde, `{ creada: false, ...evaluacion }`, sin escribir nada.
   - ¿Ya hay una pendiente para ese pedido? `yaExiste(existente)` la devuelve con `yaExiste: true` y `solicitudPendiente: { tipo, skus, creadaEn }`: se informa **esa** solicitud, no la que se intentó crear (si el cliente ya pidió un cambio y ahora pide una devolución, el agente tiene que decirle que hay un cambio pendiente).
   - `save` dentro de un `try`: si Postgres responde `23505` (el índice único de la 9.2), dos solicitudes llegaron a la vez; se busca la que ganó y se devuelve como `yaExiste`.
   - `avisar(id, 'creada')` y la respuesta con `siguientePaso`.
5. En `postventa.herramientas.ts`: `DEFINICIONES_POSTVENTA.solicitar_postventa` (número, correo, `tipo`, `skus`, `motivo`, `falla` con `default(false)`) y la herramienta en `paraAiSdk()`, que solo llama a `solicitar()`.
6. Agregar al `describe('Pedidos y solicitudes')` el test «si la política no lo permite, no crea nada y devuelve la razón» (TM-1002, devolución de un producto en oferta).
7. Correrlo:
   ```bash
   npx vitest run test/postventa.spec.ts
   ```
   Resultado: 12 tests en verde.

## Decir sí o sí
- Si la política no lo permite, no se crea nada: la herramienta devuelve la razón y, si la hay, la alternativa (por ejemplo, «todavía se puede pedir un cambio»), para que el modelo las explique.
- Pedir dos veces no duplica: devuelve la solicitud que ya existe. El `findOneBy` cubre el caso normal; el índice único y el `23505` cubren las dos solicitudes al mismo tiempo.
- La herramienta no tiene lógica propia: valida la entrada con Zod y llama al service. La misma regla vale para REST, MCP o el agente.
- `falla` lo marca el modelo según lo que cuenta el cliente; por eso la solicitud igual queda pendiente para una persona.

## Cierre
- `npx tsc --noEmit` sin errores y 12 tests en verde en `test/postventa.spec.ts`.
- «Ya hay herramientas. Falta el agente que las use conversando con el cliente».
