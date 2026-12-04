# 5a.3 Ajustes de stock sin carreras

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 8 min · código: rama `modulo-05a`

**Objetivo:** que dos ajustes de stock simultáneos nunca se pisen ni dejen el stock negativo.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 5a.2, con el `ajustarStock` ingenuo (leer, sumar, guardar).
- `docker compose up -d` y la app corriendo con `npm run start:dev` (el catálogo de demo cargado: `POL-NEG-M` tiene 3 unidades).
- Una terminal con `psql` abierto: `docker compose exec db psql -U postgres -d tienda`.
- Una lámina o dibujo con la línea de tiempo de dos ajustes (paso 1).
- Archivo abierto: `src/productos/productos.service.ts`.

## En pantalla
1. La versión ingenua y la línea de tiempo: `POL-NEG-M` tiene 3. Dos personas del equipo restan 2 al mismo tiempo.
   - A lee 3 y B lee 3.
   - Las dos validan `3 - 2 >= 0`: pasa.
   - A guarda 1 y B guarda 1.
   - Resultado: se vendieron 4 poleras de las 3 que había, y el stock dice 1.
2. Reemplaza `ajustarStock` por la versión de la rama:
   ```ts
   async ajustarStock(sku: string, cantidad: number, motivo: string): Promise<Producto> {
     const resultado = await this.repo
       .createQueryBuilder()
       .update(Producto)
       .set({ stock: () => 'stock + :cantidad' })
       .where('sku = :sku AND stock + :cantidad >= 0', { sku: sku.toUpperCase(), cantidad })
       .returning('*')
       .execute();

     if (!resultado.affected) {
       const producto = await this.porSku(sku); // 404 si no existe
       throw new BadRequestException(
         `No se puede restar ${-cantidad}: ${producto.sku} tiene ${producto.stock} unidades`,
       );
     }
     const actualizado = this.repo.create(
       (resultado.raw as Record<string, unknown>[]).map(desdeFila)[0],
     );
     this.logger.log(`Stock ${actualizado.sku}: ${cantidad > 0 ? '+' : ''}${cantidad} (${motivo})`);
     return actualizado;
   }
   ```
   Y al final del archivo, `desdeFila`, que traduce `precio_clp` a `precioClp`.
3. Recorre las piezas: la suma la hace la base con el valor que tiene en ese instante; el `WHERE` impide quedar bajo cero; `RETURNING` devuelve la fila actualizada sin otra consulta; `affected = 0` significa "no existe" (404) o "no alcanza" (400).
4. En `psql`, lo mismo que hace el código, dos veces seguidas:
   ```sql
   UPDATE productos SET stock = stock - 2
    WHERE sku = 'POL-NEG-M' AND stock - 2 >= 0 RETURNING stock;
   ```
   La primera devuelve `1`; la segunda, `UPDATE 0`.
5. La última red de seguridad, también en `psql`:
   ```sql
   UPDATE productos SET stock = -1 WHERE sku = 'POL-NEG-M';
   ```
   Error: `violates check constraint "productos_stock_check"`.
6. Deja el dato como estaba: `UPDATE productos SET stock = 3 WHERE sku = 'POL-NEG-M';`.

## Decir sí o sí
- Con un agente que escribe, esto ya no es teoría: dos personas del equipo pueden pedirle ajustes a la vez.
- Un solo `UPDATE` es atómico: Postgres bloquea la fila, el segundo `UPDATE` espera al primero y vuelve a evaluar el `WHERE` con el stock nuevo. No hace falta una transacción ni un lock a mano.
- El `CHECK (stock >= 0)` de la tabla es la última red de seguridad, aunque el código tenga un bug.
- `RETURNING` entrega nombres de columna (`precio_clp`), no de propiedad: por eso `desdeFila`.
- El test que lanza tres restas simultáneas y comprueba que solo una pasa lo escribimos en la 5a.9, cuando tengamos base de tests.

## Cierre
- `npm run build` sin errores; en `psql`, `SELECT stock FROM productos WHERE sku = 'POL-NEG-M'` devuelve 3.
- "El catálogo ya está en Postgres y es seguro escribir en él. Ahora vamos a la segunda mitad del módulo: buscar por significado. Primero, qué es un embedding."

## A fondo

### Por qué en memoria no había carrera y ahora sí
Node ejecuta tu JavaScript en un solo hilo. En el módulo 4, `ajustarStock` leía, validaba y escribía el arreglo sin ningún `await` entre medio: nadie podía meterse en la mitad.

Con la base, la versión ingenua tiene dos `await`: uno para leer (`porSku`) y otro para guardar (`save`). Mientras espera la respuesta de Postgres, Node atiende otra petición. Esa segunda petición lee el mismo stock viejo. Este patrón se llama "leer, modificar, escribir", y su falla clásica es la actualización perdida (lost update): la segunda escritura pisa a la primera.

### El SQL que manda TypeORM
El query builder genera algo así:

```sql
UPDATE "productos" SET "stock" = stock + $1
 WHERE sku = $2 AND stock + $1 >= 0
RETURNING *
-- $1 = -2, $2 = 'POL-NEG-M'
```

`set({ stock: () => 'stock + :cantidad' })` usa una función a propósito. Con una función, TypeORM pega el texto como expresión SQL. Con un string (`stock: 'stock + 1'`), lo mandaría como valor, y Postgres respondería `invalid input syntax for type integer: "stock + 1"`. Como es SQL literal, nunca metas ahí texto del usuario: los valores van siempre como `:cantidad`.

TypeORM reutiliza el mismo `$1` para las dos apariciones de `:cantidad`.

### Qué hace Postgres con tres restas al mismo tiempo
Es el test de la 5a.9: `POL-NEG-M` tiene 3 y llegan tres `ajustarStock(..., -2, ...)` a la vez. Cada una usa una conexión distinta del pool, así que de verdad llegan juntas a Postgres.

1. Cada `UPDATE` sin transacción explícita corre en su propia transacción (autocommit), con el nivel por defecto, Read Committed.
2. A encuentra la fila, calcula `3 - 2 >= 0`, escribe 1 y bloquea la fila hasta su commit.
3. B y C encuentran la misma fila, pero está bloqueada. Esperan.
4. A hace commit. B toma la fila y, como cambió, Postgres vuelve a evaluar el `WHERE` sobre la versión nueva: `1 - 2 >= 0` es falso. B actualiza 0 filas.
5. C pasa por lo mismo y también actualiza 0 filas.

El paso 4 es el comportamiento documentado de Read Committed: el segundo `UPDATE` espera al primero y reevalúa su condición sobre la fila actualizada. Por eso la validación tiene que estar en el `WHERE`. Si la validas en JavaScript antes del `UPDATE`, vuelves a tener la carrera.

### `affected`, `raw` y `RETURNING`
En Postgres, TypeORM llena `resultado.affected` con el conteo de filas que informa el servidor y `resultado.raw` con las filas de `RETURNING`. Esas filas traen nombres de columna (`precio_clp`), no de propiedad, porque no pasan por la entidad. `desdeFila` las traduce y `repo.create` arma una instancia de `Producto`.

Cuando `affected` es 0 hay dos causas posibles, y el código las distingue con una segunda consulta. `porSku` lanza 404 si el SKU no existe. Si existe, el problema era el stock y responde 400. Entre el `UPDATE` y esa lectura otra petición podría cambiar el stock, así que el número del mensaje es informativo, no una garantía. Con una cantidad positiva el `WHERE` siempre se cumple, así que solo puede fallar por SKU inexistente.

### El `CHECK` como red de seguridad
`CHECK (stock >= 0)` se evalúa en cada `INSERT` y `UPDATE`. Postgres le pone nombre solo, con la forma tabla, columna y `check`: `productos_stock_check`. Si se viola, la sentencia entera falla con el código SQLSTATE `23514` (`check_violation`).

En la app, esa falla llega como `QueryFailedError` de TypeORM, que Nest convierte en un 500. Es correcto que sea así: si el `CHECK` salta, hay un bug en el código, no un error del usuario. La validación normal es el `WHERE`, que responde un 400 claro.

### Alternativas y sus costos
- `SELECT ... FOR UPDATE` dentro de una transacción: bloquea la fila al leer y libera al hacer commit. Funciona, pero son dos o tres viajes a la base con la fila bloqueada todo ese rato.
- Bloqueo optimista con una columna de versión (`@VersionColumn` en TypeORM): no bloquea, pero si otro escribió primero tienes que reintentar.
- Nivel `SERIALIZABLE`: Postgres detecta el conflicto y aborta una de las transacciones con un error de serialización. También obliga a reintentar.
- Un mutex en memoria de Node: solo sirve con una instancia de la app. Con dos réplicas no protege nada.

El `UPDATE` condicional gana aquí porque la regla cabe en una sola sentencia. Cuando una operación toca varias filas o tablas (por ejemplo, descontar stock de varios productos de un pedido), ya necesitas una transacción.

### Errores típicos
- El test de la carrera pasa a veces y falla otras: la validación quedó en JavaScript y no en el `WHERE`.
- El producto devuelto trae `precioClp: undefined` y un `precio_clp` suelto: falta pasar por `desdeFila`.
- `new row for relation "productos" violates check constraint "productos_stock_check"`: algo escribió sin pasar por `ajustarStock`, o el `WHERE` cambió.

### Para leer más
- https://www.postgresql.org/docs/16/transaction-iso.html
- https://www.postgresql.org/docs/16/sql-update.html
- https://www.postgresql.org/docs/16/dml-returning.html
- https://www.postgresql.org/docs/16/ddl-constraints.html
