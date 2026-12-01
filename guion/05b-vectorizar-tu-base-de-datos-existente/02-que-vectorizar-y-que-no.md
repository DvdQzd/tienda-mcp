# 5b.2 Qué vectorizar y qué no

> Módulo 5b · Vectorizar tu base de datos existente · 6 min · código: rama `modulo-05b`

**Objetivo:** escribir `textoParaEmbedding()`, el texto de cada producto que se convierte en vector, y `hashTexto()`.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.1 (catálogo de 59 productos).
- `docker compose up -d`. No hace falta tener la app corriendo.
- Abierto: `src/productos/producto.entity.ts`, para mirar los campos.

## En pantalla
1. Recorrer los campos de `Producto` y clasificarlos en voz alta: nombre, categoría, color y descripción *describen* el producto; precio, stock y talla son datos exactos que cambian seguido.
2. Crear `src/productos/productos-vectorizacion.service.ts` (por ahora solo con dos funciones; la clase llega en la 5b.4):
   ```ts
   import { createHash } from 'node:crypto';
   import type { Producto } from './producto.entity';

   // Qué se vectoriza: lo que describe al producto. Precio, stock y talla NO:
   // cambian seguido, no tienen "significado" y se filtran mejor con SQL.
   export function textoParaEmbedding(
     p: Pick<Producto, 'nombre' | 'categoria' | 'color' | 'descripcion'>,
   ): string {
     return `${p.nombre} (${p.categoria}, color ${p.color}). ${p.descripcion}`;
   }

   export function hashTexto(texto: string, modelo: string): string {
     return createHash('sha256').update(`${modelo}\n${texto}`).digest('hex');
   }
   ```
3. Probarla sin levantar la app:
   ```bash
   npm run build
   node -e "console.log(require('./dist/productos/productos-vectorizacion.service').textoParaEmbedding({nombre:'Polerón polar',categoria:'poleron',color:'azul',descripcion:'Abriga sin abultar.'}))"
   ```
   → `Polerón polar (poleron, color azul). Abriga sin abultar.`

## Decir sí o sí
- Precio, stock y talla quedan fuera: cambian seguido, no tienen "significado" y se filtran mejor con SQL. Si vectorizaras el stock, cada venta obligaría a pagar un embedding nuevo.
- El color sí entra: "algo negro y elegante" es una necesidad que se describe con palabras.
- La firma usa `Pick<...>` con solo esos cuatro campos: así el compilador no te deja meter el precio por accidente.
- `hashTexto()` resume en 64 caracteres *qué texto* y *con qué modelo* se generó el vector. Se guarda junto al vector y sirve para comprobar (en los tests de la 5b.9) que el vector corresponde al texto actual.

## Cierre
- `npm run build` sin errores y el `node -e` imprime el texto esperado.
- "Ya sabemos qué vamos a vectorizar. Ahora hay que hacerle espacio en la tabla, sin romper lo que ya funciona."
