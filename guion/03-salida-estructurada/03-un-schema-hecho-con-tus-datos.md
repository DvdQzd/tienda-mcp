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
5. Explicar `aTupla()`: en Zod 4, `z.enum` acepta cualquier arreglo, incluso vacío, pero un enum vacío no deja pasar ningún valor; si el catálogo viniera vacío, mejor un error claro que un schema que rechaza todo.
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

## A fondo

### De `PRODUCTOS` al schema
`opciones()` recorre el catálogo y saca los valores únicos de tres campos. `new Set()` guarda el orden en que aparece cada valor por primera vez. Con los 7 productos del arreglo, el resultado es:

```json
{
  "categorias": ["polera", "poleron"],
  "colores": ["negro", "blanco", "gris", "azul"],
  "tallas": ["M", "L", "S", "XL"]
}
```

Las tallas no salen de S a XL, sino en el orden de aparición: el primer producto es `POL-NEG-M`. Al modelo le da lo mismo. Pero si un test compara el enum de tallas como string, tiene que usar ese orden. El test de 3.6 compara los colores, que sí salen en el orden de la lista.

`crearSchemaFiltros()` se llama en cada request de `/asistente/buscar`. Hoy el catálogo es fijo. Cuando venga de una base de datos, el schema seguirá al catálogo sin tocar el prompt.

### Lo que gana el enum en cada proveedor
El enum se convierte en `"enum": ["negro", "blanco", "gris", "azul"]` dentro del JSON Schema. Qué pasa si el modelo quiere decir «verde agua» depende del proveedor (lección 3.2):

- **Anthropic con salida nativa y Google**: restringen la generación al schema. El modelo no puede escribir un color fuera de la lista. Lo esperable es que omita el campo, que es justo lo que pide la descripción.
- **OpenAI con `strictJsonSchema: false`**: el schema es una guía. El modelo puede escribir `"verde"`. Zod lo rechaza con este mensaje real: `Invalid option: expected one of "negro"|"blanco"|"gris"|"azul"`. Ahí entra la corrección de 3.5.

En los tres casos, lo que llega a `filtrar()` es un color que existe. Ese es el punto: el enum convierte "ojalá el modelo use bien los nombres" en una garantía del código.

Los enums distinguen mayúsculas. `"Gris"` no es `"gris"`, y Zod lo rechaza.

### `.optional()`, `.default()` y `.nullable()`
Tres formas de decir "puede no venir", con efectos distintos. Probado con Zod 4.6.7:

| En Zod | En el JSON Schema | Si el modelo no manda el campo | Si manda `null` |
| --- | --- | --- | --- |
| `.optional()` | no está en `required` | queda ausente | error |
| `.default(true)` | `"default": true`, no está en `required` | Zod pone `true` | error |
| `.nullable()` | tipo unión con `null` | error, salvo que sea también opcional | pasa como `null` |

Ejemplo real: `{}` validado con el schema de filtros da `{ "soloConStock": true }`. Y `{ "soloConStock": null }` falla con «Invalid input: expected boolean, received null». El `default` solo actúa cuando el campo falta, no cuando viene `null`.

### `additionalProperties: false` contra lo que hace Zod
El JSON Schema que recibe el proveedor dice `additionalProperties: false`: no se permiten campos extra. Pero `z.object()` no rechaza claves desconocidas: las borra. Si el modelo responde `{ "talla": "L", "extra": 1 }`, `resultado.output` es `{ "talla": "L", "soloConStock": true }`, sin error.

Para este caso está bien: un campo de más no rompe la búsqueda. Si quisieras rechazarlo, Zod 4 tiene `z.strictObject()`, que falla con «Unrecognized key: "extra"».

### Las descripciones son prompt
Cada `.describe()` viaja como `description` en el schema, en cada llamada. Es el lugar natural para el conocimiento de la tienda: sinónimos («buzo», «hoodie»), modismos chilenos («lucas», «plomo») y la regla de `soloConStock`.

Tres consecuencias prácticas:

- Escribe para el modelo, con ejemplos concretos. «Talla pedida» basta porque los valores ya están en el enum.
- Son tokens de entrada en cada request. Un schema con descripciones largas encarece cada búsqueda.
- Con Anthropic, el AI SDK agrega al final de la descripción los límites que no puede mandar como JSON Schema (lección 3.2). Tu descripción y esos límites terminan en el mismo texto.

Según la documentación de Anthropic, la salida estructurada compila el schema a una gramática. La primera vez que se usa un schema hay latencia extra, y la gramática queda en caché 24 horas desde el último uso. Un schema que cambia con el catálogo implica una compilación nueva cada vez que cambia el catálogo. Con un catálogo que cambia poco, no se nota.

### `aTupla()` y Zod 4
En Zod 3, `z.enum` exigía una tupla no vacía en los tipos (`[string, ...string[]]`). En Zod 4.6.7 la firma acepta cualquier `readonly string[]`, y `z.enum([])` funciona: genera el JSON Schema `{ "not": {} }`, que no acepta ningún valor. El modelo no tendría ninguna respuesta válida para ese campo.

Por eso `aTupla()` sigue siendo útil: falla temprano con «El catálogo no tiene valores para el enum». El tipo de retorno `[T, ...T[]]` ya no es necesario en Zod 4, pero no estorba. Si eso pasara, el `Error` se lanza en el controlador antes de llamar al modelo. No es un `AISDKError`, así que el `LlmErrorFilter` no lo toma y Nest responde 500.

### `import type` y el tipo de `opciones()`
`ReturnType<ProductosService['opciones']>` saca el tipo de lo que devuelve el método, sin repetirlo a mano. Si mañana `opciones()` agrega un campo, el tipo lo sigue.

`import type` se borra al compilar: `filtros.schema.ts` no carga `productos.service.ts` en runtime. En el controlador es al revés. Ahí `ProductosService` se importa como valor, porque Nest usa la clase como token de inyección. Nest 12 tiene un mensaje para ese error: si importas un service inyectable con `import type`, sugiere cambiarlo por `import`.

### Para leer más
- https://zod.dev/json-schema
- https://json-schema.org/understanding-json-schema/reference/object
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs
