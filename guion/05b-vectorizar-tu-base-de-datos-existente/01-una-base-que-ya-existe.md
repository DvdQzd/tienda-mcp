# 5b.1 Una base que ya existe

> Módulo 5b · Vectorizar tu base de datos existente · 8 min · código: rama `modulo-05b`

**Objetivo:** cargar el catálogo ampliado (59 productos) y mostrar que la búsqueda por palabras no encuentra lo que la persona *necesita*.

## Antes de grabar
- Estado de partida: rama `modulo-05a`, con la base del 5a ya creada (7 productos y las políticas indexadas).
- `docker compose up -d` (Postgres con pgvector).
- `.env` del 5a: `AI_PROVIDER=mock`, `EMBEDDINGS_PROVIDER=mock`.
- Abiertos: `src/productos/datos-iniciales.ts` y `src/productos/productos.seed.ts`.

## En pantalla
1. Mostrar `datos-iniciales.ts` del 5a: 7 productos, todos "Polera básica" o "Polerón canguro". Con eso no hay nada interesante que buscar por significado.
2. Traer el catálogo ampliado de la rama final:
   ```bash
   git show origin/modulo-05b:src/productos/datos-iniciales.ts > src/productos/datos-iniciales.ts
   ```
   Recorrer el archivo: `BASICOS` (los 7 de siempre, los tests anteriores los usan), `LINEAS` (8 líneas con descripciones distintas: térmica, lino, dry-fit, Cordillera…) y `AMPLIADO`, que arma línea × color × talla con stock determinista (sin `Math.random`). 7 + 52 = 59.
3. En `productos.seed.ts`, cambiar el seed para que agregue lo que falta sin pisar lo existente:
   ```ts
   async onApplicationBootstrap() {
     await this.sembrar();
   }

   // ON CONFLICT DO NOTHING: si vienes del módulo 5a, agrega solo el catálogo ampliado.
   // updateEntity(false): sin esto, TypeORM pide RETURNING de las columnas con default y copia
   // el resultado en PRODUCTOS_INICIALES por posición. Las filas que ya existían no vuelven,
   // así que las descripciones quedarían corridas en memoria para la próxima siembra.
   async sembrar() {
     const antes = await this.repo.count();
     await this.repo
       .createQueryBuilder()
       .insert()
       .values(PRODUCTOS_INICIALES)
       .orIgnore()
       .updateEntity(false)
       .execute();
     const nuevos = (await this.repo.count()) - antes;
     if (nuevos > 0) this.logger.log(`Catálogo de demo: ${nuevos} productos nuevos`);
   }
   ```
4. `npm run start:dev`. En el log: `Catálogo de demo: 52 productos nuevos`.
5. `curl -s localhost:3000/productos | jq length` → `59`.
6. La búsqueda de siempre (la misma que usa `buscar_productos`):
   ```bash
   curl -s 'localhost:3000/productos?q=algo%20abrigado%20para%20el%20invierno'
   ```
   → `[]`. Mostrar por qué: `ProductosService.buscar()` exige que cada palabra aparezca en SKU, nombre, categoría, color o talla. "Abrigado" no aparece en ninguno, aunque el Polerón canguro "abriga harto en invierno" y la térmica es "ideal para el frío".

## Decir sí o sí
- En un sistema real no puedes apagar la tienda, borrar la base y volver a cargarla con vectores. Todo este módulo trata de agregar embeddings a algo que está funcionando y sigue cambiando.
- La persona no busca "polera térmica manga larga": busca "algo para el frío". La búsqueda por palabras no entiende eso; la búsqueda por significado sí.
- El seed ahora usa `orIgnore()` (`ON CONFLICT DO NOTHING`): agrega los productos que faltan y no toca los que ya están. Va con `updateEntity(false)`: si no, TypeORM copia lo que devuelve el `INSERT` en los objetos que le pasaste, emparejando por posición, y las filas saltadas corren todo. Pasa justo en este caso, cuando ya había productos del 5a, y se nota en la siembra siguiente del mismo proceso (en los tests, la del próximo `crearApp`).
- Los tests de `buscar.spec.ts` asumen el catálogo de 7 productos; los ajustamos en la 5b.9.

## Cierre
- `npx tsc --noEmit` sin errores y `GET /productos` devuelve 59 productos.
- "Ya tenemos una base con datos de verdad. Antes de vectorizarla hay que decidir qué texto de cada producto vale la pena convertir en vector."

## A fondo

### Por qué un catálogo ampliado y cómo se arma
Con 7 productos que se llaman "Polera básica" o "Polerón canguro", cualquier búsqueda devuelve casi lo mismo. Para ver la diferencia entre buscar por palabras y buscar por significado hacen falta descripciones distintas entre sí.

`datos-iniciales.ts` tiene tres partes:

- `BASICOS`: los 7 SKU del inicio (`POL-NEG-M`, `PLN-GRI-L`, etc.). Los tests de los módulos anteriores los nombran, así que no se tocan.
- `LINEAS`: 8 líneas, cada una con un código (`TER`, `LIN`, `DRY`, `AND`, `ORG`, `POL`, `OVR`, `ZIP`), una descripción propia, un precio, 2 colores y 3 o 4 tallas.
- `AMPLIADO`: un `flatMap` que cruza línea × color × talla. El SKU sale de los códigos: `TER-NEG-M`, `LIN-BEI-XL`, `AND-BLA-S`.

Las cuentas: 6 líneas con 3 tallas dan 6 SKU cada una (36) y 2 líneas con 4 tallas dan 8 cada una (16). En total 52, más los 7 básicos, 59.

El stock usa `(i * 7 + j * 5 + k * 3) % 13`, donde `i`, `j` y `k` son las posiciones de línea, color y talla. Es determinista: todos ven el mismo catálogo, y los tests pueden afirmar cosas como "`POL-BLA-M` tiene stock 0". Con esa fórmula quedan 6 SKU agotados: `POL-BLA-M`, `TER-NEG-S`, `LIN-BEI-XL`, `AND-NEG-S`, `ORG-BEI-L` y `ZIP-GRI-L`. Con `Math.random` cada corrida sería distinta y los tests de stock fallarían a veces.

### Qué SQL genera el seed nuevo
El query builder arma un solo `INSERT` con muchas filas:

```sql
INSERT INTO "productos"("sku", "nombre", "descripcion", "categoria", "talla", "color", "precio_clp", "stock")
VALUES ($1, $2, ...), ($9, $10, ...), ...
ON CONFLICT DO NOTHING
```

`orIgnore()` agrega el `ON CONFLICT DO NOTHING` (en TypeORM 1.1.3, `InsertQueryBuilder` lo escribe tal cual para Postgres). Sin columna de conflicto, cubre cualquier violación de unicidad. Aquí la única es la llave primaria `sku`.

Si vienes del 5a, Postgres encuentra los 7 SKU básicos, salta esas filas sin error e inserta las otras 52. Por eso el log dice `52 productos nuevos`.

Sin `orIgnore()`, el `INSERT` choca con el primer SKU repetido y Postgres responde con el código `23505` (`duplicate key value violates unique constraint`). Una sentencia es atómica: falla entera y no entra ninguna de las 52.

### Qué hace `updateEntity(false)` y por qué hace falta
Por defecto, TypeORM quiere dejar tus objetos al día con lo que generó la base. Para eso agrega un `RETURNING` con las columnas que tienen default, son generadas o son fechas automáticas (`EntityMetadata.getInsertionReturningColumns()`). En `Producto`, la única es `descripcion` (`@Column('text', { default: '' })`), así que el SQL termina en `RETURNING "descripcion"`.

Después, `ReturningResultsEntityUpdator.insert()` recorre los objetos que le pasaste y copia en cada uno la fila devuelta *en la misma posición*: `raw[0]` va al objeto 0, `raw[1]` al 1, y así.

El problema aparece al combinarlo con `ON CONFLICT DO NOTHING`. Según la documentación de Postgres, `RETURNING` devuelve valores solo por cada fila efectivamente insertada. Paso a paso, con la base del 5a:

1. Le pasas 59 objetos. Los 7 primeros son los básicos, que ya existen.
2. Postgres inserta 52 y devuelve 52 filas. La primera es la de `TER-NEG-S`.
3. TypeORM copia esa descripción ("Primera capa térmica…") en el objeto 0, que es `POL-NEG-M`.
4. Todo el arreglo `PRODUCTOS_INICIALES` queda corrido en memoria. La base está bien.
5. En la siguiente siembra del mismo proceso, se insertan esas descripciones equivocadas. En los tests pasa en el próximo `crearApp()`, que hace `TRUNCATE` y vuelve a sembrar.

`updateEntity(false)` apaga ese `RETURNING` y la copia. No necesitamos nada de vuelta: el conteo antes y después basta para el log.

### Por qué la búsqueda por palabras devuelve `[]`
`ProductosService.buscar()` arma un `WHERE` con un `ILIKE` por palabra sobre `unaccent(' ' || p.sku || ' ' || p.nombre || ' ' || p.categoria || ' ' || p.color || ' ')`. Las tallas se tratan aparte, como palabra exacta. Cada palabra tiene que aparecer completa en algún campo, y todas tienen que cumplirse (`AND`).

Con "algo abrigado para el invierno", la palabra "abrigado" no aparece en ningún nombre ni color. La descripción ni siquiera está entre los campos buscados. Aunque la agregaras, `ILIKE '% abrigado %'` no calza con "abriga", y menos con "ideal para el frío".

Alternativas reales, y por qué no resuelven esto:

- Full-text search de Postgres (`to_tsvector('spanish', ...)`): reduce las palabras a su raíz ("abrigado" y "abriga" pueden quedar iguales). Pero no relaciona "abrigado" con "térmica" ni con "frío".
- Trigramas (`pg_trgm`): toleran errores de tipeo, no sinónimos.
- Embeddings: comparan significado. Es lo que construye este módulo.

### Por qué no upsert
`orUpdate()` (un `ON CONFLICT ... DO UPDATE`) también "agrega lo que falta", pero además pisa lo existente. En una tienda viva eso borraría lo que el equipo editó: si alguien cambió el precio de `POL-NEG-M`, cada arranque lo devolvería al valor de demo. `DO NOTHING` es la opción segura. El costo: si cambias una descripción en `datos-iniciales.ts`, las filas que ya existen no se enteran.

### Errores típicos
- Olvidar `updateEntity(false)`. Síntoma: todo funciona la primera vez, pero en la segunda siembra del mismo proceso aparecen descripciones cambiadas de producto. En los tests se ve como fallas raras solo en el segundo `crearApp()` de un archivo.
- Usar `insert()` sin `orIgnore()` sobre una base con datos: `QueryFailedError` con código `23505` y no se inserta nada.
- Contar con `result.identifiers` o con `raw` para saber cuántos entraron: con `updateEntity(false)` no hay `RETURNING`. Por eso el seed compara `count()` antes y después. Ojo: si otro proceso inserta al mismo tiempo, ese número es aproximado. Para un log alcanza.

### Para leer más
- https://www.postgresql.org/docs/current/sql-insert.html
- https://typeorm.io/docs/query-builder/insert-query-builder
