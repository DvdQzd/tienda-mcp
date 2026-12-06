# 5a.2 Los productos pasan a la base

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 12 min · código: rama `modulo-05a`

**Objetivo:** que `ProductosService` lea y escriba en Postgres con TypeORM, sin tocar el controlador REST ni las herramientas del asistente.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 5a.1 (tabla `productos` creada y vacía).
- `docker compose up -d` con `db` en estado `healthy`.
- `.env` con `AI_PROVIDER=mock`.
- Archivos abiertos: `src/productos/productos.service.ts`, `productos.module.ts`, `productos.controller.ts`, `productos.herramientas.ts`, `src/database/opciones.ts`.

## En pantalla
1. Crea `src/productos/producto.entity.ts`. Muestra `@Entity('productos')`, `@PrimaryColumn` en `sku`, `precioClp` con `name: 'precio_clp'` y la columna nueva `descripcion` (texto libre que se vectoriza en el módulo 5b). Los tipos `Categoria` y `Talla` se exportan desde aquí.
2. En `opciones.ts` agrega `Producto` a `entities`.
3. Mueve el catálogo a `src/productos/datos-iniciales.ts` (`PRODUCTOS_INICIALES`, ahora con `descripcion`) y crea `productos.seed.ts`: en `onApplicationBootstrap`, si `count()` da 0, llama a `sembrar()`. `sembrar()` es público porque los tests lo van a usar.
4. En `productos.module.ts`: `imports: [TypeOrmModule.forFeature([Producto])]`, y `ProductosSeed` en `providers` y en `exports`.
5. Reescribe `productos.service.ts` con `@InjectRepository(Producto)`:
   - `export type { Producto } from './producto.entity'`, para no romper los imports existentes.
   - `buscar`: query builder ordenado por `sku` (`orderBy('p.sku')`, el mismo orden que tenía el arreglo en memoria) con un `andWhere` por palabra. Las mismas reglas de la 4.4, ahora en SQL: una talla exacta va como `p.talla = :t0`; cualquier otra palabra, como `unaccent(...) ILIKE :p0_0 OR ... ILIKE :p0_1` con sus variantes (singular, masculino o femenino), rodeadas de espacios para que calce solo la palabra completa. `escaparLike()` hace que un `%` o `_` escrito por el usuario se busque literal, no como comodín.
   - `porSku` con `findOneBy`, `stockBajo` con `LessThanOrEqual`, `filtrar` con `FindOptionsWhere`, `MoreThan(0)` y `order: { precioClp: 'ASC', sku: 'ASC' }`: sin el `sku` de desempate, dos productos con el mismo precio pueden salir en cualquier orden, y el test de la 5a.9 fallaría a veces.
   - `opciones()` con `SELECT DISTINCT` ordenado (ahora es `async`).
   - `ajustarStock` queda ingenuo a propósito (esta versión no está en la rama; se reemplaza en la 5a.3):
     ```ts
     async ajustarStock(sku: string, cantidad: number, motivo: string): Promise<Producto> {
       const producto = await this.porSku(sku);
       if (producto.stock + cantidad < 0) {
         throw new BadRequestException(
           `No se puede restar ${-cantidad}: ${producto.sku} tiene ${producto.stock} unidades`,
         );
       }
       producto.stock += cantidad;
       await this.repo.save(producto);
       this.logger.log(`Stock ${producto.sku}: ${cantidad > 0 ? '+' : ''}${cantidad} (${motivo})`);
       return producto;
     }
     ```
6. Corre `npm run build`: los errores salen en `filtros.schema.ts` (`categorias` no existe en una `Promise`) y en `asistente.controller.ts` por arrastre. Cambia el tipo en `filtros.schema.ts` a `Awaited<ReturnType<ProductosService['opciones']>>` y en el controlador usa `crearSchemaFiltros(await this.productos.opciones())`. Con eso compila.
7. Ahora busca a mano los usos de `this.productos.` (Find references en el editor), porque hay dos que compilan pero quedan mal:
   - En `/asistente/buscar`, `productos: this.productos.filtrar(filtros)` devolvería `{}` (una `Promise` serializada). Agrega `await`.
   - En `productos.mcp.ts`, `json()` recibe `unknown`, así que acepta una `Promise` sin reclamar. Los tres métodos pasan a `async` con `await`. En `consultarStock` el `await` además es lo que hace que el `try/catch` capture el `NotFoundException`.
8. Muestra que `productos.controller.ts` y `productos.herramientas.ts` no cambiaron: `git diff --stat` no los lista.
9. `npm run start:dev`: aparece `Catálogo de demo cargado (7 productos)`. Prueba:
   ```bash
   curl 'localhost:3000/productos?q=basica%20blanco'   # POL-BLA-M y POL-BLA-S
   curl localhost:3000/productos/stock-bajo
   curl -i localhost:3000/productos/NO-EXISTE          # 404
   ```
10. Reinicia la app: el log del seed ya no aparece, porque la tabla tiene datos.

## Decir sí o sí
- El controlador REST y las herramientas del AI SDK no cambiaron ni una línea: Nest y el AI SDK esperan las promesas solos. MCP y `/asistente/buscar` solo agregan `await`. Es el beneficio de la arquitectura del módulo 1: la lógica vive en un solo lugar.
- Pasar de síncrono a `async` es el cambio en que el compilador menos ayuda: donde el valor se usa como `unknown` o se devuelve dentro de un objeto, una `Promise` olvidada compila igual. Revisa cada uso.
- `unaccent` quita las tildes en la base y `normalizar()` las quita del texto buscado: "basica" encuentra "básica".
- El texto del usuario va siempre como parámetro (`:p0_0`, `:t0`), nunca pegado dentro del SQL.
- `opciones()` ahora sale en orden alfabético desde la base (azul, blanco, gris, negro). Lo vamos a ver en un test en la 5a.9.
- El seed nunca pisa datos: solo carga el catálogo si la tabla está vacía.
- `npm test` queda en rojo hasta la 5a.9, porque los tests todavía crean `new ProductosService()` sin repositorio. `npm run build` no lo detecta porque el `tsconfig.json` solo incluye `src/`.

## Cierre
- `npm run build` sin errores y el `curl` de `basica blanco` devuelve los dos SKU.
- "Funciona, pero `ajustarStock` tiene un problema que en memoria no existía: dos ajustes al mismo tiempo se pueden pisar. Eso arreglamos en la próxima lección."

## A fondo

### La entidad describe, la migración manda
`Producto` es un mapeo: le dice a TypeORM que la clase corresponde a la tabla `productos` y qué propiedad va con qué columna. Con `synchronize: false`, opciones como `length: 120` o `default: ''` no crean nada en la base. Quedan como documentación y como insumo si algún día usas `migration:generate`. La verdad del esquema está en la migración de la 5a.1.

La opción que sí importa en cada consulta es `name: 'precio_clp'`. Con ella, TypeORM traduce `precioClp` a `precio_clp` en `find`, en `findOneBy` y en las rutas `p.precioClp` del query builder. No la traduce en SQL crudo ni en lo que devuelve `RETURNING`: por eso aparece `desdeFila` en la 5a.3.

Los números llegan como `number` porque las columnas son `integer`: el driver `pg` convierte `int4` a número. Si algún día usas `bigint` o `numeric`, llegan como `string` para no perder precisión, y hay que convertirlos.

### Repositorios e inyección
`TypeOrmModule.forFeature([Producto])` registra en `ProductosModule` un provider con el token `ProductoRepository` (el nombre de la entidad más `Repository`). `@InjectRepository(Producto)` pide ese token. El repositorio usa el `DataSource` global que creó `forRootAsync`.

Dos errores que vas a ver alguna vez:
- `Nest can't resolve dependencies of the ProductosService (?)`, nombrando `ProductoRepository`: falta `forFeature([Producto])` en el módulo donde vive el service.
- `No metadata for "Producto" was found.`: la entidad no está en `entities` de `opcionesBaseDeDatos`. Compila, pero falla en la primera consulta.

### Qué SQL sale de cada método
`porSku` con `findOneBy({ sku })` genera un `SELECT` con `WHERE "sku" = $1` y `LIMIT 1`. `stockBajo` usa `LessThanOrEqual(umbral)`, que se vuelve `"stock" <= $1`. En `filtrar`, cada clave del objeto `where` se une con `AND`, `MoreThan(0)` se vuelve `"stock" > $n` y el `order` se vuelve `ORDER BY "precio_clp" ASC, "sku" ASC`.

`buscar` arma la consulta a mano con el query builder. Sigue el ejemplo `poleras negras talla m`:

1. `normalizar` deja `poleras negras talla m` (minúsculas, sin tildes).
2. `poleras` da `poleras` y, sin la `s`, `polera`; como `polera` termina en `a`, se agrega la variante `polero`.
3. `negras` da `negras`, `negra` y `negro`.
4. `talla` se salta y `m` va como talla exacta.

El SQL queda más o menos así:

```sql
SELECT ... FROM "productos" "p"
WHERE (unaccent(' ' || p.sku || ' ' || p.nombre || ' ' || p.categoria || ' ' || p.color || ' ') ILIKE $1
       OR unaccent(...) ILIKE $2 OR unaccent(...) ILIKE $3)
  AND (unaccent(...) ILIKE $4 OR unaccent(...) ILIKE $5 OR unaccent(...) ILIKE $6)
  AND p.talla = $7
ORDER BY "p"."sku" ASC
-- $1 = '% poleras %', $2 = '% polera %', $3 = '% polero %',
-- $4 = '% negras %', $5 = '% negra %', $6 = '% negro %', $7 = 'M'
```

TypeORM cambia cada `:p0_0` por `$1`, `$2`, etc., y manda los valores aparte. Postgres nunca los interpreta como SQL: eso es lo que evita la inyección.

Fíjate en los espacios. Los campos van rodeados de un espacio, y cada patrón es `'% polera %'`, con un espacio a cada lado de la palabra. Así calza solo la palabra completa, igual que el `Set` de palabras de la 4.4. Sin esos espacios, `'%polero%'` calzaría dentro de `Poleron` (después de `unaccent`), y "poleras" traería también los polerones. Es la misma regla de la 4.4, dicha en SQL.

El límite que queda es el de toda búsqueda por palabras: no entiende sinónimos. Eso lo mejora la búsqueda semántica del módulo 5b.

### `ILIKE`, comodines y `escaparLike`
`ILIKE` es `LIKE` sin distinguir mayúsculas. En `LIKE`, `%` significa "cualquier texto" y `_` "un carácter cualquiera". Si el usuario escribe `100%`, sin escapar buscarías "100 seguido de cualquier cosa". En Postgres el carácter de escape por defecto de `LIKE` es la barra invertida, así que `escaparLike` convierte `100%` en `100\%` y el `%` se busca literal.

`unaccent()` viene de la extensión del mismo nombre, que crea la migración. Si falta, el error es `function unaccent(text) does not exist`.

### `opciones()` y el orden
`select('DISTINCT p.color', 'valor')` con `orderBy('valor')` genera un `SELECT DISTINCT ... ORDER BY valor`. `getRawMany` devuelve filas planas `{ valor }`, sin pasar por la entidad. El orden alfabético depende de la collation de la base. Con la imagen por defecto sale `azul, blanco, gris, negro`, que es lo que espera el test de la 5a.9.

### El seed y el ciclo de vida
`onApplicationBootstrap` corre cuando todos los módulos ya se inicializaron. Para entonces el `DataSource` está conectado y las migraciones aplicadas, y la app todavía no escucha en el puerto. Por eso el seed puede consultar `count()` sin miedo. (En realidad el `DataSource` ya está listo antes, porque su factory async se resuelve mientras Nest instancia los providers; `onApplicationBootstrap` deja además claro que es un paso de arranque, no de construcción.)

`repo.save(arreglo)` guarda todo en una transacción. Como la clave primaria `sku` no es generada, TypeORM primero consulta qué SKUs ya existen para decidir entre `INSERT` y `UPDATE`. `repo.create(p)` convierte cada objeto plano en una instancia de `Producto`.

### Por qué una `Promise` olvidada compila
TypeScript reclama cuando usas una `Promise` donde se espera otro tipo. Pero `json(data: unknown)` acepta cualquier cosa, y un objeto literal `{ productos: ... }` no tiene un tipo esperado. Al serializar, `JSON.stringify` convierte una `Promise` en `{}`, sin error.

El caso de `consultarStock` es más sutil. `return this.productos.porSku(sku)` dentro de un `try` sin `await` devuelve la promesa tal cual. Si después se rechaza, el `catch` ya terminó y no la captura. Con `return json(await ...)`, el rechazo ocurre dentro del `try`.

### Errores típicos
- `relation "productos" does not exist`: la app conectó a una base donde no corrieron las migraciones. Revisa `DATABASE_URL` y la tabla `migrations`.
- Un endpoint responde `{}` o `"productos": {}`: falta un `await`.
- `npm test` en rojo con errores dentro del service: los tests viejos crean `new ProductosService()` sin repositorio, así que `this.repo` es `undefined`. Se arregla en la 5a.9.

### Para leer más
- https://docs.nestjs.com/techniques/database
- https://docs.nestjs.com/fundamentals/lifecycle-events
- https://www.postgresql.org/docs/16/functions-matching.html
- https://www.postgresql.org/docs/16/unaccent.html
