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
