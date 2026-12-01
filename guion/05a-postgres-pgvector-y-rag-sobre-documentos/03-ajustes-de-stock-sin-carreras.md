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
