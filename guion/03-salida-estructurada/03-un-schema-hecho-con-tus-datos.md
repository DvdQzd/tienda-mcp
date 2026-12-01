# 3.3 Un schema hecho con tus datos

> Módulo 3 · Salida estructurada · 8 min · código: rama `modulo-03`

**Objetivo:** armar el schema de filtros con los valores reales del catálogo, para que el modelo solo pueda elegir colores, tallas y categorías que la tienda vende.

## Antes de grabar
- Estado de partida: el código como quedó al final de 3.2 (no hay rama intermedia; `modulo-03` es el estado final del módulo).
- No hace falta el servidor ni Docker.
- Archivos abiertos: `src/productos/productos.service.ts`. Se crea `src/asistente/filtros.schema.ts`.

## En pantalla
1. `src/productos/productos.service.ts`: mostrar rápido el arreglo `PRODUCTOS` (colores negro, blanco, gris, azul; tallas S a XL; categorías polera y poleron).
2. Agregar `opciones()` al final de `ProductosService`:
   ```typescript
   // Los valores que existen en el catálogo. Se usan para armar el schema del modelo,
   // así no puede inventar un color que la tienda no vende.
   opciones() {
     const unicos = <K extends keyof Producto>(campo: K) =>
       [...new Set(PRODUCTOS.map((p) => p[campo]))] as Producto[K][];
     return {
       categorias: unicos('categoria'),
       colores: unicos('color'),
       tallas: unicos('talla'),
     };
   }
   ```
3. Crear `src/asistente/filtros.schema.ts`:
   ```typescript
   import { z } from 'zod';
   import type { ProductosService } from '../productos/productos.service';

   // El schema se arma con los valores reales del catálogo.
   // Cada .describe() es una instrucción para el modelo: escríbelas pensando en él.
   export function crearSchemaFiltros(opciones: ReturnType<ProductosService['opciones']>) {
     return z.object({
       categoria: z
         .enum(aTupla(opciones.categorias))
         .optional()
         .describe('Tipo de prenda. "polerón", "buzo", "hoodie" o "sudadera" son poleron.'),
       color: z
         .enum(aTupla(opciones.colores))
         .optional()
         .describe('Color pedido, solo si coincide con uno de la lista. "plomo" es gris.'),
       talla: z.enum(aTupla(opciones.tallas)).optional().describe('Talla pedida'),
       precioMaxClp: z
         .number()
         .int()
         .positive()
         .optional()
         .describe('Precio máximo en pesos chilenos. "35 lucas" o "35 mil" = 35000.'),
       soloConStock: z
         .boolean()
         .default(true)
         .describe('false solo si la persona pide ver también lo agotado'),
     });
   }

   export type FiltrosBusqueda = z.infer<ReturnType<typeof crearSchemaFiltros>>;

   function aTupla<T extends string>(valores: T[]): [T, ...T[]] {
     if (valores.length === 0) throw new Error('El catálogo no tiene valores para el enum');
     return valores as [T, ...T[]];
   }
   ```
4. Recorrer el schema campo por campo: enums con datos del catálogo, `.optional()` en lo que la persona puede no decir, `.int().positive()` en el precio, `.default(true)` en `soloConStock`.
5. Explicar `aTupla()`: `z.enum` necesita al menos un valor (una tupla no vacía); si el catálogo viniera vacío, mejor un error claro que un schema roto.
6. Terminal: `npx tsc --noEmit` → sin errores.

## Decir sí o sí
- Con un enum, el modelo solo puede elegir colores que la tienda vende. Si inventa uno («verde agua»), la validación lo rechaza.
- El schema se arma en cada búsqueda a partir del catálogo: si mañana agregas polerones verdes, el schema se actualiza solo, sin tocar el prompt.
- Las descripciones son instrucciones: «plomo es gris», «35 lucas = 35000», «buzo o hoodie es poleron». Ahí va el conocimiento de la tienda.
- `soloConStock` tiene `default(true)`: si el modelo no lo manda, Zod lo completa. Solo es `false` si la persona pide ver lo agotado.
- `import type` para `ProductosService`: solo usamos su tipo, no la clase.

## Cierre
- Comprobación: `npx tsc --noEmit` sin errores (el schema todavía no se usa; eso viene en la próxima lección).
- Siguiente: en 3.4 conectamos todo en `POST /asistente/buscar`: el modelo llena el schema y el código busca con esos filtros.
