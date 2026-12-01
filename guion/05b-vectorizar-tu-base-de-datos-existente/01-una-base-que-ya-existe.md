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
