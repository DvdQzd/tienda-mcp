# 9.2 Pedidos en la base

> Módulo 9 · Proyecto final: agente de postventa · 12 min · código: rama `modulo-09`

**Objetivo:** crear las tablas de postventa, sus entidades y cuatro pedidos de demo que cubren los casos de la política.

## Antes de grabar
- Estado de partida: rama `modulo-08`, con `docker compose up -d` (Postgres y Redis).
- `.env` con `AI_PROVIDER=mock` basta.
- Abiertos: `src/database/opciones.ts`, `src/app.module.ts`, `test/helpers.ts`.

## En pantalla
1. Crear `src/database/migrations/1764540000005-postventa.ts` con cuatro tablas: `pedidos` (`numero` como llave, `email`, `estado` con `CHECK`, `entregado_en date`, `total_clp`), `items_pedido` (con `en_oferta`), `solicitudes_postventa` y `notificaciones` (con `referencia text NOT NULL UNIQUE`). Las dos últimas se usan en 9.5 y 9.7, pero van en la misma migración. El número 0005 es menor que el de `ajustes_stock` (0006, del módulo 8): no importa, TypeORM aplica todas las migraciones que no figuran en la tabla `migrations`, sin mirar el orden.
2. Detenerse en el índice único parcial:
   ```sql
   CREATE UNIQUE INDEX solicitudes_una_pendiente ON solicitudes_postventa (pedido_numero) WHERE estado = 'pendiente'
   ```
3. Crear `src/postventa/pedido.entity.ts` (`Pedido` e `ItemPedido`, `@OneToMany` con `cascade: ['insert']`) y `src/postventa/solicitud.entity.ts` (`SolicitudPostventa`, con los tipos `TipoSolicitud` y `EstadoSolicitud`). Mostrar que `entregadoEn` es `string | null`: una columna `date` llega como `'YYYY-MM-DD'`.
4. En `src/database/opciones.ts`: agregar `Pedido`, `ItemPedido` y `SolicitudPostventa` a `entities` y `Postventa1764540000005` a `migrations`.
5. Crear `src/postventa/reglas.ts` solo con las tres funciones de fechas (`diasEntre`, `hoyEnChile`, `haceDias`). «Las explico en la 9.4; hoy las necesita el seed».
6. Crear `src/postventa/pedidos.seed.ts`: `TM-1001` entregado hace 5 días, `TM-1002` en oferta hace 20, `TM-1003` hace 45, `TM-1004` despachado, y `export const NUMEROS_DEMO` con los cuatro números (los usan los evals en la 9.9). `sembrar()` agrega los que faltan y, a los que ya existen, les vuelve a poner la fecha de entrega y el estado de hoy. `onApplicationBootstrap()` siembra solo con `SEMBRAR_DATOS_DEMO=true` (inyectar `ConfigService`).
7. Crear `src/postventa/postventa.module.ts` con `TypeOrmModule.forFeature([Pedido, ItemPedido, SolicitudPostventa])`, `PedidosSeed` en `providers` y `exports`, y agregar `PostventaModule` a `src/app.module.ts`.
8. En `test/helpers.ts`: sumar `pedidos, items_pedido, solicitudes_postventa, notificaciones` al `TRUNCATE` y llamar a `app.get(PedidosSeed).sembrar()`.
9. `npm run start:dev`: en el log, la migración y `Pedidos de demo: 4 nuevos`.
10. Probar el índice en vivo (y borrar la prueba):
    ```bash
    docker compose exec db psql -U postgres -d tienda -c "INSERT INTO solicitudes_postventa (pedido_numero, tipo, skus, motivo) VALUES ('TM-1001', 'cambio', '{POL-NEG-M}', 'prueba');"
    ```
    La primera vez entra; la segunda falla con `duplicate key value violates unique constraint "solicitudes_una_pendiente"`. Después: `DELETE FROM solicitudes_postventa;`.

## Decir sí o sí
- Cada pedido de demo es un caso de la política: dentro de plazo, en oferta, fuera de plazo y en camino.
- Las fechas de entrega se calculan relativas a hoy en cada arranque, para que el demo funcione cualquier día: si no, a los pocos días `TM-1001` quedaría fuera de plazo y el demo cambiaría solo.
- `SEMBRAR_DATOS_DEMO=false` en una tienda real: estos números y correos salen en el curso.
- La regla de una sola solicitud pendiente por pedido vive en la base (índice único parcial): se cumple aunque lleguen dos solicitudes al mismo tiempo, cosa que un `if` en el código no garantiza.
- El esquema lo definen las migraciones, no las entidades (`synchronize: false`, como en todo el curso).

## Cierre
- `npx tsc --noEmit` sin errores y la app arranca con los cuatro pedidos: `docker compose exec db psql -U postgres -d tienda -c "SELECT numero, estado, entregado_en FROM pedidos;"`.
- «Ya hay pedidos. Ahora, ¿cómo sabe el agente que el pedido es tuyo?».

## A fondo

### Las tablas y por qué tienen esa forma
La migración `1764540000005-postventa.ts` crea cuatro tablas con SQL escrito a mano (`queryRunner.query`), como todas las migraciones del curso:

- `pedidos`: la llave es `numero text` (`'TM-1001'`), no un `serial`. Es el identificador que el cliente conoce y escribe, así que no hace falta otro. `estado` tiene un `CHECK (estado IN ('pagado', 'despachado', 'entregado'))`: la base rechaza cualquier otro valor aunque el código tenga un bug.
- `items_pedido`: una fila por producto, con `REFERENCES pedidos(numero) ON DELETE CASCADE`. `precio_clp` y `en_oferta` se copian al momento de la compra. No se leen de `productos`, porque el precio de hoy puede ser otro y la política mira si *se compró* en oferta.
- `solicitudes_postventa`: `id uuid DEFAULT gen_random_uuid()` (función nativa desde Postgres 13; el proyecto usa la imagen `pgvector/pgvector:pg16`), `skus text[]` (un arreglo de Postgres) y `estado` con `DEFAULT 'pendiente'`.
- `notificaciones`: la bandeja de salida de correos, con `referencia text NOT NULL UNIQUE`. Esa columna es la que evita correos duplicados en la 9.7.

Los montos van en `integer` y en pesos (`total_clp`): el peso chileno no tiene decimales, así que no hacen falta `numeric` ni `float`, y no hay errores de redondeo.

### El índice único parcial
```sql
CREATE UNIQUE INDEX solicitudes_una_pendiente ON solicitudes_postventa (pedido_numero) WHERE estado = 'pendiente'
```
Un índice único normal sobre `pedido_numero` permitiría una sola solicitud por pedido *en toda su vida*. El `WHERE` lo hace parcial: el índice solo contiene las filas que cumplen el predicado. Así, un pedido puede tener muchas solicitudes `aprobada` o `rechazada`, pero como máximo una `pendiente`.

Cómo funciona por debajo:

1. En cada `INSERT` o `UPDATE`, Postgres evalúa `estado = 'pendiente'` para la fila nueva.
2. Si se cumple, busca en el índice otra fila con el mismo `pedido_numero`. Si existe, aborta con el código `23505` (`unique_violation`) y el mensaje `duplicate key value violates unique constraint "solicitudes_una_pendiente"`. Postgres dice «constraint» aunque técnicamente sea un índice.
3. Si no se cumple (por ejemplo, el `UPDATE` que la pasa a `aprobada`), la fila sale del índice y libera el lugar para una solicitud nueva.

Lo más importante: si dos transacciones insertan a la vez una pendiente para `TM-1001`, la segunda **espera** a que la primera termine. Si la primera confirma, la segunda falla con `23505`; si la primera se deshace, la segunda pasa. Por eso la regla se cumple con cualquier cantidad de instancias de la app. Un `if` en el código («¿ya hay una pendiente?») tiene una ventana entre leer y escribir donde dos requests pueden pasar a la vez.

### Por qué `entregado_en` es `date` y no `timestamptz`
La política habla de «días corridos desde que recibes el pedido»: días de calendario, no períodos de 24 horas. Una columna `date` guarda solo año, mes y día, sin hora ni zona horaria. `timestamptz`, en cambio, guarda un instante (Postgres lo convierte a UTC) y habría que decidir en qué zona horaria se corta el día antes de restar.

En el lado de Node hay una trampa. El driver `pg` convierte una columna `date` en un `Date` de JavaScript a medianoche *local*. TypeORM, para columnas `type: 'date'`, lo vuelve a convertir a texto `'YYYY-MM-DD'` antes de entregártelo. Por eso la entidad declara `entregadoEn: string | null`. Pero si lees la columna con `db.query(...)` crudo, no pasa por TypeORM y te llega un `Date`. Por eso el test de la siembra usa `entregado_en::text`.

### Entidades, `cascade` y la siembra
`@OneToMany(() => ItemPedido, (item) => item.pedido, { cascade: ['insert'] })` hace que `this.pedidos.save(pedido)` inserte también los items que vienen dentro: un `INSERT` en `pedidos` y después los de `items_pedido`, con `pedido_numero` tomado del pedido. Solo `insert`: actualizar o borrar items desde el pedido no está permitido, a propósito.

`sembrar()` hace dos cosas distintas:

- Pedido que no existe (`existsBy`): lo crea con sus items.
- Pedido que ya existe: `this.pedidos.update(numero, { entregadoEn, estado })`, que genera un `UPDATE pedidos SET entregado_en = $1, estado = $2 WHERE numero = $3`. No toca los items ni las solicitudes.

Las fechas salen de `haceDias(5)`, `haceDias(20)` y `haceDias(45)`, calculadas sobre «hoy en Chile» (la 9.4 explica por qué). Si hoy es `2026-12-04`, `TM-1001` queda entregado el `2026-11-29`. Mañana, al reiniciar, quedará el `2026-11-30`: siempre 5 días antes.

`onApplicationBootstrap()` es un hook del ciclo de vida de Nest: corre una vez, cuando todos los módulos ya se inicializaron (la conexión a la base existe y las migraciones ya corrieron por `migrationsRun: true`), antes de que la app empiece a escuchar.

### El orden de las migraciones
TypeORM lee la tabla `migrations` y ejecuta todas las clases registradas cuyo nombre no aparece ahí, ordenadas por el timestamp del nombre. No exige que una migración nueva sea posterior a la última ejecutada: esa validación existe en el código de TypeORM, pero está comentada. Por eso `Postventa1764540000005` corre aunque `AjustesStock1764540000006` ya esté aplicada. En una base nueva corren en orden: 0005, 0006, 0007.

### Errores típicos
- `relation "pedidos" does not exist`: falta registrar `Postventa1764540000005` en `migrations` de `opciones.ts`.
- `No metadata for "Pedido" was found`: falta la entidad en `entities` o en `TypeOrmModule.forFeature`.
- La siembra falla con `null value in column "pedido_numero"`: falta `cascade` o la relación inversa `(item) => item.pedido`.
- La prueba del índice no falla la segunda vez: revisa que la primera fila quedó con `estado = 'pendiente'` (es el `DEFAULT`).

### Para leer más
- https://www.postgresql.org/docs/16/indexes-partial.html
- https://www.postgresql.org/docs/16/index-unique-checks.html
- https://www.postgresql.org/docs/16/datatype-datetime.html
- https://docs.nestjs.com/fundamentals/lifecycle-events
