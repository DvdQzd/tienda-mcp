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

## A fondo

### El recorrido de `solicitar()`
Cada paso tiene una razón:

1. `buscarPedido(numero, email)`. Si no hay pedido, lanza `NotFoundException(PEDIDO_NO_ENCONTRADO)`. Aquí sí se lanza, a diferencia de `consultar_pedido`: pedir un cambio sobre un pedido que no es tuyo es una entrada inválida. Desde el agente, el AI SDK convierte la excepción en un `tool-error` y el modelo recibe el texto del mensaje, que es el mismo genérico de la 9.3.
2. `evaluarSolicitud(...)`. Si no corresponde, devuelve `{ creada: false, permitido: false, razon, condiciones }` y **no escribe nada**. La razón y las condiciones (por ejemplo, «Todavía se puede pedir un cambio de talla o color») son lo que el modelo usa para explicar.
3. `findOneBy({ pedidoNumero, estado: 'pendiente' })`. Si ya hay una pendiente, devuelve `yaExiste(existente)`.
4. El `INSERT`, dentro de un `try`.
5. `avisar(id, 'creada')` y la respuesta con `creada: true`, `solicitudId`, `estado` y `siguientePaso`.

La evaluación va **antes** de buscar duplicados. Si el cliente pide algo que no corresponde, recibe la razón aunque tenga otra solicitud pendiente.

### `yaExiste`: informar la que existe, no la que se pidió
`yaExiste(s)` devuelve `solicitudPendiente: { tipo, skus, creadaEn }` de la solicitud **guardada**. Si Ana ya pidió cambiar `PLN-GRI-L` y ahora pide devolver `POL-NEG-M`, el agente le tiene que decir «tienes un cambio pendiente del polerón», no «tu devolución ya está en revisión». El test de casos borde lo comprueba con `solicitudPendiente: { tipo: 'cambio', skus: ['PLN-GRI-L'] }` y `not.toHaveProperty('permitido')`.

### Dos defensas contra duplicados
El `findOneBy` cubre el caso normal: el cliente repite la petición en otro mensaje. Pero entre el `SELECT` y el `INSERT` hay una ventana. Si el cliente hace doble clic, o el modelo llama dos veces a la herramienta en el mismo paso, dos requests pueden pasar el `SELECT` a la vez y los dos intentan insertar.

Ahí actúa el índice único parcial `solicitudes_una_pendiente` de la 9.2:

1. El request A inserta la fila pendiente de `TM-1001`, todavía sin confirmar.
2. El request B intenta insertar otra para `TM-1001`. Postgres ve en el índice una fila sin confirmar con la misma llave y **bloquea** a B hasta que A termine.
3. A confirma. B se despierta y falla con `23505`.
4. El `catch` de B reconoce el error, busca la solicitud que ganó (`findOneByOrFail`) y devuelve `yaExiste`.

Si A se hubiera deshecho, B habría insertado sin error. Ningún request queda mal: uno crea y el otro informa la existente.

### Cómo se reconoce el `23505`
```ts
if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
```
TypeORM envuelve cualquier error de la consulta en `QueryFailedError` y guarda el original del driver `pg` en `driverError`. Ese error trae el `SQLSTATE` de Postgres en `code`: `23505` es `unique_violation`. También trae `constraint` (el nombre del índice) y `detail` («Key (pedido_numero)=(TM-1001) already exists.»).

Se compara el código y no el texto del mensaje, porque el mensaje cambia con el idioma del servidor (`lc_messages`) y el código no. Una versión más estricta también revisaría `driverError.constraint === 'solicitudes_una_pendiente'`, para no confundirlo con otro índice único que agregues después.

### La transacción (desde la 9.7) y el error que evita
En el código final, el `INSERT` va dentro de `this.db.transaction(async (m) => ...)` junto con `registrarAviso`. Cuando el `INSERT` falla con `23505`, Postgres marca la transacción como abortada y TypeORM hace `ROLLBACK` y vuelve a lanzar el error. Por eso el `catch` y el `findOneByOrFail` están **fuera** de la transacción.

Si intentaras consultar dentro de la misma transacción después del error, Postgres respondería `current transaction is aborted, commands ignored until end of transaction block` (código `25P02`). Es un error muy común cuando alguien atrapa una excepción de base de datos dentro de una transacción y sigue usándola.

Otra regla de TypeORM: dentro de `transaction`, todo va por el `EntityManager` que recibes (`m`). Si usas `this.solicitudes` (el repositorio global), esa consulta corre en otra conexión, fuera de la transacción.

### Alternativa: `ON CONFLICT DO NOTHING`
En vez de atrapar el error, se puede insertar con `INSERT ... ON CONFLICT DO NOTHING RETURNING id`. Sin `conflict_target`, cubre todos los índices únicos, incluido el parcial. Si no vuelve ninguna fila, hubo conflicto y buscas la existente. TypeORM lo ofrece con `createQueryBuilder().insert()...orIgnore()`.

Ventajas: no hay excepción y no se aborta la transacción. Costos: pierdes `save` y `create` de la entidad, y tienes que leer el resultado crudo. El proyecto prefiere el `try/catch` porque la carrera es rara y el código queda más fácil de leer.

### Qué devuelve `save` y de dónde sale `estado`
`m.save(m.create(SolicitudPostventa, {...}))` genera un `INSERT ... RETURNING` con las columnas que tienen valor por defecto o se generan: `id`, `falla`, `estado` y `creada_en`. Por eso `solicitud.id` y `solicitud.estado === 'pendiente'` existen sin otra consulta, aunque el código nunca escribió `estado`.

### La herramienta no tiene lógica propia
`solicitar_postventa` es `execute: async (datos) => this.postventa.solicitar(datos)`. Toda la regla está en el service. El schema de Zod solo valida la forma: `tipo` como enum, `skus` con al menos uno, `motivo` de 3 a 500 caracteres y `falla` con `.default(false)`. Ese default hace que `falla` sea opcional en el JSON Schema que ve el modelo y que llegue `false` a `execute` si el modelo no lo manda.

`falla` lo marca el modelo según el relato del cliente, y la descripción del campo lo acota («costura abierta, mancha de origen o defecto de la tela»). Como el código no puede verificar una falla, `falla: true` abre todas las puertas de la política. Por eso la solicitud igual queda pendiente para que una persona pida la foto.

### Errores típicos
- El segundo `solicitar()` crea otra fila: el índice no existe (migración vieja) o el `findOneBy` busca por el número sin normalizar.
- `EntityNotFoundError` en el `catch`: entre el `23505` y la búsqueda, alguien resolvió la solicitud ganadora. Es teórico (milisegundos), pero existe.
- `QueryFailedError` sin `code`: estás leyendo `error.code` en un error que no vino de Postgres. Revisa primero `instanceof QueryFailedError`.

### Para leer más
- https://www.postgresql.org/docs/16/errcodes-appendix.html
- https://www.postgresql.org/docs/16/sql-insert.html
- https://typeorm.io/docs/transactions
- https://www.postgresql.org/docs/16/index-unique-checks.html
