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

## A fondo

### Qué es "el texto que se vectoriza"
Un modelo de embeddings recibe un texto y devuelve un arreglo de números de largo fijo. En este proyecto son 768 (`DIMENSION_EMBEDDINGS`, la misma columna `vector(768)` del 5a). Textos con significado parecido quedan cerca en ese espacio.

El modelo no ve la fila de la tabla: ve un solo string. `textoParaEmbedding()` decide qué string representa a cada producto. Para `LIN-BEI-M` queda así:

```text
Polera de lino (polera, color beige). Polera liviana de lino, fresca y transpirable para el calor del verano, la playa o vacaciones al norte.
```

Ese texto es la "identidad semántica" del producto. Todo lo que no esté ahí, la búsqueda por significado no lo puede usar.

### Por qué precio, stock y talla quedan fuera
Hay cuatro razones, y cada una basta por sí sola:

1. **Frecuencia de cambio.** El stock cambia con cada venta y el precio con cada oferta. Si fueran parte del texto, cada cambio dejaría el vector viejo y habría que pagar otro.
2. **Los números no se representan bien.** Un modelo de embeddings no compara magnitudes: "29990" y "30000" no quedan "cerca" de forma confiable. Un `WHERE precio_clp <= 30000` es exacto.
3. **La garantía.** Si la persona pide talla L, mostrarle una M es un error, no un resultado "un poco menos parecido". Lo exacto va en SQL (5b.7).
4. **La talla es una letra.** "L" o "M" casi no aportan significado. El mock incluso descarta las palabras de 2 letras o menos (`p.length > 2` en `embeddings-mock.ts`), así que ahí desaparecerían igual.

El color sí entra, porque la gente lo usa para describir lo que busca ("algo negro y elegante").

Un efecto lateral útil: como la talla no está en el texto, `AND-BLA-S`, `AND-BLA-M` y `AND-BLA-L` tienen exactamente el mismo texto y el mismo vector. Eso facilita agrupar por línea en la búsqueda.

### Una optimización que el código no hace
Los 59 SKU tienen solo 20 textos distintos: 4 en los básicos (negro, blanco, gris y azul) y 16 en las líneas (8 líneas × 2 colores). El backfill igual manda los 59 al proveedor y paga los repetidos.

Para un catálogo de demo da lo mismo. Con un catálogo real de millones de SKU, deduplicar por texto (o por hash) antes de llamar al proveedor puede ahorrar bastante. No está implementado; si lo haces, el hash de la sección siguiente es la llave natural.

### `Pick<...>` y lo que realmente protege
`Pick<Producto, 'nombre' | 'categoria' | 'color' | 'descripcion'>` es un tipo con solo esos cuatro campos. Dentro de la función, escribir `p.precioClp` no compila: `Property 'precioClp' does not exist on type ...`. Esa es la protección: nadie mete el precio en el template por accidente.

Lo que no impide es pasarle un `Producto` completo. TypeScript acepta objetos con campos de más cuando no son literales, y eso es justo lo que hace `actualizar()` en la 5b.5 con `textoParaEmbedding(actual)`.

### `hashTexto()`: qué calcula
```ts
createHash('sha256').update(`${modelo}\n${texto}`).digest('hex');
```

SHA-256 siempre produce 32 bytes. En hexadecimal son 64 caracteres: por eso la columna es `varchar(64)`. El mismo texto con el mismo modelo da siempre el mismo hash, y cualquier cambio (una coma) da otro completamente distinto.

Dos detalles de diseño:

- **El modelo va dentro del hash.** El mismo texto con otro modelo produce otro vector, así que tiene que producir otro hash.
- **El `\n` separa las dos partes.** Sin separador, el modelo "ab" con el texto "c" y el modelo "a" con el texto "bc" darían el mismo hash. Un id de modelo no lleva saltos de línea, así que el corte es inequívoco.

### Por qué guardar el hash (y para qué se usa de verdad aquí)
En el código de la rama, el hash se escribe en cada vectorización (`vectorizarYGuardar()`), pero ninguna decisión lo lee:

- `actualizar()` (5b.5) decide si re-vectorizar comparando directamente `textoParaEmbedding(actual) !== textoParaEmbedding(nuevo)`. Tiene los dos textos en memoria, así que no necesita el hash.
- `pendientes()` (5b.4) mira solo `embedding IS NULL` y `embedding_modelo`.
- Lo leen los tests de la 5b.9 y la demo de la 5b.5, para comprobar si el vector cambió.

Entonces, ¿para qué está? Porque es barato (64 caracteres por fila) y habilita cosas que de otra forma no puedes hacer:

- **Detectar deriva.** Si alguien cambia una descripción con SQL directo o desde otro sistema, sin pasar por `actualizar()`, el vector queda describiendo el texto viejo y nada lo marca como pendiente. Un proceso de reconciliación puede recalcular `hashTexto()` de cada fila y comparar con `embedding_hash`. Si no coinciden, ese vector miente.
- **Auditar** qué texto produjo cada vector, sin guardar el texto completo otra vez.
- **Deduplicar** textos iguales antes de llamar al proveedor.

Guardar el texto completo (`embedding_texto`) también serviría, y además te dejaría ver la diferencia. El costo es el espacio: duplicas la descripción en cada fila.

### Errores típicos
- **Cambiar el formato de `textoParaEmbedding()` y no re-vectorizar.** Si agregas, por ejemplo, el material al texto, los vectores guardados siguen siendo del formato anterior. `pendientes()` no se entera, porque solo mira NULL y modelo. Tienes que forzarlo: poner los embeddings en NULL con una migración, o cambiar algo que `pendientes()` sí compare.
- **Calcular el hash sobre un texto distinto del que se mandó.** En `vectorizarYGuardar()` se usa el mismo `textos[i]` para el vector y para el hash. Si los calculas por separado, tarde o temprano divergen.
- **Hash sin el modelo.** Después de cambiar de modelo, el hash diría "nada cambió" aunque el vector sea de otro espacio.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/embeddings
- https://nodejs.org/api/crypto.html
- https://www.typescriptlang.org/docs/handbook/utility-types.html
