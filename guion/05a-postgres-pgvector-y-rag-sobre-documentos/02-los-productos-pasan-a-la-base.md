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
   - `buscar`: query builder ordenado por `sku` (`orderBy('p.sku')`, el mismo orden que tenía el arreglo en memoria) con un `andWhere` por palabra. Las mismas reglas de la 4.4, ahora en SQL: una talla exacta va como `p.talla = :t0`; cualquier otra palabra, como `unaccent(...) ILIKE :p0_0 OR ... ILIKE :p0_1` con sus variantes (singular, masculino o femenino). `escaparLike()` hace que un `%` o `_` escrito por el usuario se busque literal, no como comodín.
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
