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

## A fondo

### Dos roles distintos: explicar y decidir
La política existe dos veces en el proyecto, y es a propósito:

- `docs/politicas/cambios-y-devoluciones.md` es texto. Se indexa con embeddings y el modelo lo lee con `buscar_politicas` para **explicar** («según la política de Cambios y devoluciones…»).
- `reglas.ts` es código. `evaluarSolicitud` **decide** si una solicitud corresponde.

¿Por qué no dejar que el modelo decida leyendo el documento? Porque decidir «pasaron 11 días y el plazo es 10» exige restar fechas, comparar y aplicar excepciones en orden. Un modelo lo hace bien la mayoría de las veces. Pero también puede ceder ante un cliente insistente («fueron solo 11 días, por favor»), o equivocarse en la resta. Una respuesta convincente del modelo no debe poder aprobar nada.

El costo de esta decisión es real: la política vive en dos lugares y hay que mantenerlos alineados. Si el dueño cambia el plazo de devolución a 15 días, hay que cambiar `PLAZO_DEVOLUCION_DIAS` **y** el `.md`. Los comentarios de `reglas.ts` apuntan al documento para que nadie lo olvide, y los casos de eval de la 9.9 detectan si el modelo explica algo distinto de lo que decide el código.

### Qué es una función pura y por qué importa aquí
`evaluarSolicitud` recibe todo lo que necesita (`pedido`, `tipo`, `skus`, `falla`, `hoy`) y devuelve una `Evaluacion`. No lee la base, no consulta el reloj, no llama al modelo. Con la misma entrada, siempre da la misma salida.

Eso permite tres cosas:

- **Tests sin infraestructura.** El bloque `describe('Reglas de cambios y devoluciones')` corre en milisegundos, sin Postgres ni Redis.
- **Bordes exactos.** `HOY = '2026-12-01'` está fijo en el test. Con `entregado(10)` la devolución pasa; con `entregado(11)`, no. Si la función leyera `new Date()` adentro, el test dependería del día en que lo corres.
- **Reutilización.** El mismo `evaluarSolicitud` sirve para el agente, para REST o para un script.

`hoy` entra como parámetro, con valor por defecto `hoyEnChile()` en el service (`solicitar(datos, hoy = hoyEnChile())`). Es inyección de dependencias de la forma más simple: el reloj es una dependencia más.

### El orden de las reglas importa
La función revisa en este orden, y cada `return` corta:

1. No entregado → no corresponde (el plazo aún no empieza).
2. SKU que no está en el pedido → no corresponde.
3. `falla: true` → corresponde siempre, sin mirar plazo, oferta ni tipo.
4. Cambio → hasta 30 días.
5. Devolución → no si algún item está en oferta; no después de 10 días; si no, corresponde.

Mover una regla cambia el resultado. Si la falla se revisara después de los plazos, una polera con costura abierta a los 45 días quedaría rechazada, y la política dice que no. Si la oferta se revisara después del plazo, una devolución en oferta a los 20 días diría «pasó el plazo» en vez de «en oferta no hay devolución de dinero, pero sí cambio». Las dos son «no», pero la razón le sirve al modelo para ofrecer la alternativa correcta.

Fíjate también en `items.some((item) => item.enOferta)`: si un pedido mezcla un producto en oferta y uno normal y el cliente pide devolver los dos, se rechaza todo. El cliente puede pedir solo el normal. Es una simplificación; una versión más fina evaluaría producto por producto.

Un borde no cubierto: si `entregadoEn` quedara en el futuro por un error de datos, `diasEntre` daría negativo y pasaría los plazos. Con datos reales conviene validarlo al guardar la entrega.

### Fechas y zonas horarias, a fondo
Hay tres funciones, y cada una evita una trampa distinta.

`hoyEnChile(ahora = new Date())`:
```ts
return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(ahora);
```
Un `Date` de JavaScript es un instante (milisegundos desde 1970 en UTC), no una fecha de calendario. Qué día es depende de dónde estás. `Intl.DateTimeFormat` con `timeZone: 'America/Santiago'` responde «qué día es en Santiago en este instante». El locale `en-CA` se usa solo porque formatea como `YYYY-MM-DD`; `es-CL` daría `30-11-2026` y `en-US`, `11/30/2026`.

Chile continental está en UTC-3 en verano y UTC-4 en invierno. La base de datos de zonas horarias (que Node trae incluida) conoce esos cambios; tú no tienes que calcularlos. Si el gobierno cambia las fechas del horario de verano, hay que actualizar Node para tener los datos nuevos.

`diasEntre(desde, hasta)`:
```ts
return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
```
Las dos fechas se leen como medianoche **UTC**. En UTC no hay horario de verano, así que la diferencia es siempre un múltiplo exacto de 86.400.000 ms. El `Math.round` es solo un seguro. Si las leyeras en hora local, el día del cambio de hora duraría 23 o 25 horas y la división daría 0,96 o 1,04.

`haceDias(dias, hoy)` hace la operación inversa con la misma técnica: resta días en UTC y corta con `toISOString().slice(0, 10)`.

### Un ejemplo concreto del error que evita
Son las 22:30 del 3 de diciembre en Santiago (UTC-3). En UTC ya es 01:30 del 4 de diciembre. El servidor en la nube corre en UTC.

- Con `new Date().toISOString().slice(0, 10)`, «hoy» sería `'2026-12-04'`.
- Con `hoyEnChile()`, «hoy» es `'2026-12-03'`.

Un cliente que recibió su pedido el `2026-11-23` pide la devolución. Para Chile van 10 días: corresponde. Con la fecha UTC van 11: rechazada. El cliente está dentro del plazo y el sistema le dice que no, solo por la hora en que escribió. Eso es lo que prueba el test `'"hoy" es la fecha de Chile, no la del servidor'`.

¿Por qué calcular «hoy» en Node y no en SQL? Se podría con `(now() AT TIME ZONE 'America/Santiago')::date`, pero entonces la regla dependería de la base y no sería una función pura.

### Errores típicos
- Un test de bordes pasa hoy y falla mañana: alguna función usa `new Date()` adentro en vez de recibir `hoy`.
- Off-by-one solo de noche: alguien usó `toISOString()` sobre la hora actual para sacar «hoy».
- `RangeError: Invalid time zone specified`: un nombre de zona mal escrito (`'America/Santiago '` con espacio, o `'Chile/Santiago'`).
- `NaN` en `diasEntre`: llegó un `Date` en vez de un string `'YYYY-MM-DD'` (por ejemplo, desde un `db.query` crudo).

### Para leer más
- https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat
- https://www.postgresql.org/docs/16/datatype-datetime.html
- https://vitest.dev/api/
