# 9.3 Verificar al cliente en el código

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

**Objetivo:** que un pedido solo se pueda ver con el número y el correo de la compra, y que esa verificación esté en el código.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.2, con `docker compose up -d`.
- `.env` con `AI_PROVIDER=mock` basta.
- Abierto: `src/postventa/postventa.module.ts`.

## En pantalla
1. Crear `src/postventa/postventa.service.ts`. Por ahora el constructor recibe solo el repositorio de `Pedido`; en 9.5 y 9.7 le sumamos más cosas.
2. Escribir `PEDIDO_NO_ENCONTRADO` y `buscarPedido(numero, email)`: busca por número (`trim().toUpperCase()`), con `relations: { items: true }`, y devuelve `null` si no existe o si el correo no coincide (sin importar mayúsculas ni espacios).
3. Escribir `resumen(pedido)`: número, estado, `entregadoEn`, `diasDesdeLaEntrega`, total y productos. Hacer notar lo que no está: el correo y los ids internos.
4. Crear `src/postventa/postventa.herramientas.ts`: el objeto `identificacion` (número y correo con Zod), `DEFINICIONES_POSTVENTA.consultar_pedido` y `PostventaHerramientas.paraAiSdk()` con `consultar_pedido`. Si no hay pedido, devuelve `{ encontrado: false, mensaje: PEDIDO_NO_ENCONTRADO }`, no un error.
5. Registrar `PostventaService` y `PostventaHerramientas` en `providers`, y `PostventaService` en `exports`.
6. Crear `test/postventa.spec.ts` con el bloque `describe('Pedidos y solicitudes')` y su primer test: «un pedido solo se ve con el número y el correo correctos (sin importar mayúsculas)».
7. Correrlo:
   ```bash
   npx vitest run test/postventa.spec.ts
   ```
   Resultado: 1 test en verde (`tm-1001` con `' ANA@example.com '` lo encuentra; con otro correo o con `TM-9999`, `null`).

## Decir sí o sí
- La verificación está en el código, no en las instrucciones: aunque el modelo quiera, la herramienta no entrega un pedido ajeno.
- El mensaje es el mismo si el pedido no existe o si el correo no coincide, para que nadie pueda averiguar qué números de pedido existen.
- El resumen que recibe el modelo no incluye el correo: al modelo se le pasa lo justo para responder.
- «No encontré el pedido» es una respuesta válida de la herramienta, no un error: el modelo la tiene que comunicar.

## Cierre
- `npx tsc --noEmit` sin errores y `npx vitest run test/postventa.spec.ts` con 1 test en verde.
- «Ya sabemos de quién es el pedido. Ahora, ¿le corresponde el cambio? Eso lo decide la política, en código».
