# 9.4 La política la decide el código

> Módulo 9 · Proyecto final: agente de postventa · 12 min · código: rama `modulo-09`

**Objetivo:** escribir la política de cambios y devoluciones como una función pura, `evaluarSolicitud`, con tests en los bordes.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.3. No hace falta levantar la app.
- Abiertos en pantalla dividida: `src/postventa/reglas.ts` y `docs/politicas/cambios-y-devoluciones.md`.

## En pantalla
1. Arriba de `reglas.ts`: `PLAZO_CAMBIO_DIAS = 30`, `PLAZO_DEVOLUCION_DIAS = 10`, y las interfaces `Evaluacion` (`permitido`, `razon`, `condiciones`) y `DatosEvaluacion` (con `hoy` como `'YYYY-MM-DD'`).
2. Escribir `evaluarSolicitud` en orden, señalando el párrafo de la política que respalda cada regla:
   - Si el pedido no está entregado: no corresponde, «los plazos se cuentan desde que lo recibes».
   - Si algún SKU no es del pedido: no corresponde.
   - Si hay falla: corresponde siempre (cambio o devolución, a elección del cliente), con foto y despachos pagados por la tienda.
   - Cambio: hasta 30 días corridos, sin uso, sin lavar y con etiqueta.
   - Devolución: no si hay productos en oferta; no después de 10 días (pero si van menos de 30, avisa que todavía se puede cambiar); si no, corresponde, con despacho de vuelta pagado por el cliente.
3. Volver a las funciones de fechas de la 9.2: `diasEntre` trabaja con fechas sin horas, y `hoyEnChile` usa `America/Santiago`.
4. Agregar a `test/postventa.spec.ts` el bloque `describe('Reglas de cambios y devoluciones')`: el `it.each` con 10 y 11 días, 30 y 31, oferta con devolución y oferta con cambio; y los tests de falla, de «ofrece el cambio», de pedido en camino o SKU ajeno, y de «hoy» en Chile.
5. Correrlo:
   ```bash
   npx vitest run test/postventa.spec.ts -t "Reglas"
   ```
   Resultado: 10 tests en verde (6 filas del `it.each` y 4 tests sueltos).

## Decir sí o sí
- El modelo explica la política (con `buscar_politicas`) y el código decide si corresponde: una respuesta convincente nunca aprueba una devolución fuera de plazo.
- Es una función pura: recibe el pedido y la fecha de hoy, y se prueba sin base de datos ni modelo.
- «Hoy» es la fecha de Chile y no la del servidor, que en la nube suele estar en UTC: el 1 de diciembre a las 02:00 UTC en Santiago todavía es 30 de noviembre, y un día cambia el resultado en el borde del plazo.
- Una falla no se puede verificar en el código: el cliente la declara. Por eso corresponde sin plazo (la política no fija uno), pero la decisión final la toma el equipo, que pide la foto.

## Cierre
- `npx tsc --noEmit` sin errores y `npx vitest run test/postventa.spec.ts` con 11 tests en verde.
- «Tenemos la regla. Ahora la usamos para crear la solicitud de verdad, sin duplicados».
