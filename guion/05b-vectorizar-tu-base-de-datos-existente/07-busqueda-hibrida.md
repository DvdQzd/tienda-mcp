# 5b.7 Búsqueda híbrida

> Módulo 5b · Vectorizar tu base de datos existente · 10 min · código: rama `modulo-05b`

**Objetivo:** escribir `ProductosVectorizacion.buscar()`: SQL filtra lo exacto (talla, precio, stock) y pgvector ordena por significado, en una sola consulta.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.6 (59 productos vectorizados con `mock/bolsa-de-palabras-v2`).
- `docker compose up -d`. La app puede estar detenida: la demo es en `psql`.
- Abierto: `src/productos/productos-vectorizacion.service.ts`.

## En pantalla
1. Primero la idea, en SQL puro. Los vecinos de la polera térmica negra, sin contar su propia línea:
   ```bash
   docker compose exec db psql -U postgres -d tienda -c "
     SELECT b.sku, b.nombre, round((a.embedding <=> b.embedding)::numeric, 3) AS distancia
     FROM productos a, productos b
     WHERE a.sku = 'TER-NEG-M' AND b.nombre <> a.nombre
     ORDER BY distancia LIMIT 5"
   ```
   → arriba aparece un Polerón canguro (los dos hablan de invierno). Agregar `AND b.talla = 'XL' AND b.stock > 0` al `WHERE`: mismo orden por significado, solo lo que se puede vender en XL. Eso es una búsqueda híbrida.
2. En la clase, los tipos `FiltrosRecomendacion` (categoría, talla, precio máximo, solo con stock) y `LineaRecomendada` (nombre, descripción, precio, distancia y sus `opciones` de SKU/color/talla/stock), y `const DISTANCIA_MAXIMA = 0.85`.
3. `buscar(descripcion, filtros = {}, maxLineas = 3)`:
   - Vectorizar la descripción con `vectorizarUno()`.
   - Query builder con columnas explícitas y `.addSelect('p.embedding <=> :vector', 'distancia')`, `WHERE p.embedding IS NOT NULL AND p.embedding_modelo = :modelo` (solo vectores del modelo actual), `ORDER BY distancia, p.sku`, `LIMIT 40` y el vector como parámetro (`[${vector.join(',')}]`).
   - Un `andWhere` por cada filtro que venga: `p.categoria`, `p.talla`, `p.precio_clp <= :precioMaxClp`, `p.stock > 0`.
4. Agrupar por línea (`Map` por `nombre`): descartar lo que pasa de `DISTANCIA_MAXIMA`, juntar las tallas y colores de la misma línea en `opciones` y devolver las primeras `maxLineas`.
5. `npx tsc --noEmit`. La prueba de punta a punta viene en la 5b.8 con el MCP Inspector.

## Decir sí o sí
- El SQL filtra lo exacto y pgvector ordena por significado, en una sola consulta. La talla y el precio no se le preguntan al vector: un vector no sabe si "L" es una L.
- `embedding_modelo = :modelo`: después de cambiar de modelo (5b.6), mientras el backfill avanza, hay filas con vectores del modelo anterior. Compararlas con la pregunta vectorizada por el modelo nuevo da distancias sin sentido, sin ningún error: mejor que esos productos no aparezcan hasta que se re-vectoricen.
- Se agrupa por línea de producto para no devolver ocho tallas del mismo polerón: el asistente recibe tres opciones distintas, cada una con sus tallas y colores.
- `DISTANCIA_MAXIMA` evita recomendar cualquier cosa cuando no hay nada parecido ("zapatillas" no devuelve nada). El 0.85 está calibrado para el mock: con un modelo real hay que calibrarlo de nuevo.
- Ojo: con filtros muy selectivos, un índice HNSW puede devolver menos resultados de los pedidos, porque filtra *después* de buscar los vecinos. Desde pgvector 0.8 existen los escaneos iterativos (`hnsw.iterative_scan`); revisa la documentación de la versión que uses. Con 59 filas, lo más probable es que Postgres ni use el índice (`EXPLAIN` lo muestra).
- El mock es una bolsa de palabras: acerca textos que comparten palabras (incluido el color), no sinónimos. Con un modelo real, "algo para el frío" encuentra la térmica aunque no diga "frío".

## Cierre
- `npx tsc --noEmit` sin errores.
- "La búsqueda está lista, pero nadie la usa todavía. En la próxima lección se la damos al asistente y al servidor MCP como herramienta."

## A fondo

### Qué significa "híbrida" aquí
En este curso, búsqueda híbrida es filtros exactos en SQL más orden por similitud de vectores, en una sola consulta. Ojo: en otros textos, "hybrid search" suele significar otra cosa: combinar búsqueda por palabras clave (full-text, BM25) con búsqueda vectorial y fusionar los dos rankings. Son ideas distintas; esta es la más útil para un catálogo con atributos exactos.

### El SQL que arma `buscar()`
Con `buscar('algo abrigado para el invierno', { talla: 'L', precioMaxClp: 30000, soloConStock: true })`, TypeORM genera algo equivalente a esto (los nombres de parámetros y las comillas exactas varían):

```sql
SELECT p.sku AS sku, p.nombre AS nombre, p.descripcion AS descripcion,
       p.talla AS talla, p.color AS color, p.precio_clp AS "precioClp",
       p.stock AS stock, p.embedding <=> $1 AS distancia
FROM productos p
WHERE p.embedding IS NOT NULL
  AND p.embedding_modelo = $2
  AND p.talla = $3
  AND p.precio_clp <= $4
  AND p.stock > 0
ORDER BY distancia ASC, p.sku ASC
LIMIT 40
```

`$1` es el texto `'[0.012,-0.034,...]'`. Postgres ve que el otro lado de `<=>` es `vector` y lo convierte. Si pasaras el `number[]` directo como parámetro, el driver `pg` lo mandaría como arreglo de Postgres (`{...}`) y fallaría la conversión. Por eso el `` `[${vector.join(',')}]` ``.

`getRawMany()` devuelve filas planas con los alias del `SELECT`, no entidades. Por eso no importa el `select: false` de `embedding`: aquí solo se pide la distancia.

### Qué es `<=>`
Es la distancia coseno de pgvector: 1 menos la similitud coseno. Va de 0 (misma dirección) a 2 (dirección opuesta). Con modelos reales casi todo cae entre 0 y 1. Con el mock, que tiene componentes con signo, una distancia mayor que 1 es posible.

Un ejemplo con la misma función del mock (calculado fuera de la base con los datos de `datos-iniciales.ts`; pgvector guarda `float4`, así que el tercer decimal puede variar). Con la búsqueda de arriba, las tres líneas que pasan `DISTANCIA_MAXIMA` son:

1. Polerón canguro, distancia cerca de 0.64, opción `PLN-GRI-L`. Comparte "abrig" e "invierno".
2. Polera deportiva dry-fit, cerca de 0.81.
3. Polera térmica manga larga, cerca de 0.81.

La térmica aparece tercera aunque es "para el frío": el mock no sabe que "frío" e "invierno" son parecidos. Un modelo real sí.

### Qué pasa con el índice cuando filtras
Aquí está lo más delicado. Postgres tiene dos planes posibles.

**Plan A: recorrer la tabla (exacto).** Lee las filas que cumplen el `WHERE`, calcula la distancia de cada una y ordena. El resultado es exacto. El costo crece con las filas que pasan el filtro. Con 59 productos es lo que hará Postgres casi seguro (el README de pgvector lo dice: si la tabla es chica, recorrerla puede ser más rápido). Con filtros muy selectivos, más un índice btree en la columna filtrada, también es una buena opción.

**Plan B: usar el índice HNSW (aproximado).** El índice entrega candidatos en orden de distancia y Postgres aplica el `WHERE` *después*. El README de pgvector da el ejemplo: el índice entrega hasta `hnsw.ef_search` candidatos (40 por defecto). Si tu filtro deja pasar el 10% de las filas, en promedio te quedan 4 resultados, aunque pediste 40. No hay error: simplemente llegan menos.

En `buscar()`, todos los filtros son posteriores al índice: talla, precio, stock y también `embedding_modelo = :modelo`. Durante un cambio de modelo, el índice tiene vectores de los dos modelos mezclados, y los del modelo viejo se descartan después de ocupar lugares entre los candidatos.

Qué hacer cuando el plan B devuelve poco:

- **Escaneos iterativos (pgvector 0.8.0 o superior).** `SET hnsw.iterative_scan = strict_order` (o `relaxed_order`) hace que el índice siga buscando hasta juntar suficientes resultados o llegar a `hnsw.max_scan_tuples` (20.000 por defecto). Con `relaxed_order` el orden puede quedar levemente desordenado; el README propone reordenar con un CTE `MATERIALIZED`.
- **Subir `hnsw.ef_search`.** Más candidatos, más recall, más lento.
- **Índices parciales.** Si filtras por pocos valores distintos (por ejemplo, `categoria`), un índice HNSW por valor con `WHERE (categoria = 'polera')`.

Un detalle práctico: esos `SET` son de sesión. TypeORM usa un pool, así que la conexión que configuras vuelve al pool con la configuración puesta. Usa `SET LOCAL` dentro de una transacción para que valga solo para esa consulta.

La imagen `pgvector/pgvector:pg16` del `docker-compose.yml` no fija la versión de pgvector. Para saber cuál tienes: `SELECT extversion FROM pg_extension WHERE extname = 'vector'`.

### Cuándo Postgres puede usar el índice
Según la sección de troubleshooting del README de pgvector, la consulta necesita `ORDER BY` por el operador de distancia, ascendente, y un `LIMIT`. `ORDER BY 1 - (embedding <=> ...) DESC` no usa el índice. El operador tiene que calzar con el del índice (`<=>` con `vector_cosine_ops`).

`buscar()` ordena por `distancia, p.sku`: la segunda llave desempata productos con la misma distancia (como las tallas de una misma línea, que tienen el mismo vector). No verifiqué si con esa segunda llave el planner igual usa el índice; con una tabla grande, revísalo con `EXPLAIN ANALYZE` antes de confiar en él. Para forzar la prueba, el README sugiere `SET LOCAL enable_seqscan = off` dentro de una transacción.

### Agrupar por línea, después del `LIMIT`
La consulta trae hasta 40 filas (SKU) y el `Map` las junta por `nombre`. Dos consecuencias:

- `nombre` funciona como id de línea. "Polera básica" negra y blanca quedan en la misma línea, con sus colores en `opciones`.
- El agrupado ocurre después del `LIMIT`. Si una línea tuviera 30 SKU muy cercanos, se comería casi todo el `LIMIT 40` y podrías terminar con menos de 3 líneas. Con este catálogo (máximo 8 SKU por línea) no pasa. La alternativa en SQL es `DISTINCT ON (nombre)` o una función de ventana.

### `DISTANCIA_MAXIMA` y cómo calibrarla
Sin umbral, la búsqueda siempre devuelve "lo menos lejano", aunque no tenga nada que ver. Con "zapatillas", ninguna fila del mock baja de 0.85, así que el resultado es `[]` y el asistente puede decir "no tenemos eso".

El 0.85 sirve para el mock. Las políticas del 5a usan 0.8 (`DocumentosService`). Con un modelo real, las distancias típicas cambian por completo. Para calibrar: arma una lista de búsquedas que *sí* deberían encontrar algo y otras que *no*, mira las distancias que salen y pon el umbral entre los dos grupos.

### Errores típicos
- **`invalid input syntax for type vector`**: pasaste el arreglo sin convertirlo a `'[...]'`.
- **Resultados vacíos después de cambiar de modelo**: el backfill no ha terminado. `GET /productos/vectorizacion` lo muestra.
- **Menos resultados de los esperados con filtros, solo en producción**: el plan B con un filtro selectivo. Mira `EXPLAIN` y considera los escaneos iterativos.
- **Recomendaciones absurdas sin ningún error**: vectores de dos modelos mezclados. Por eso el filtro por `embedding_modelo`.

### Para leer más
- https://github.com/pgvector/pgvector
- https://www.postgresql.org/docs/current/using-explain.html
- https://typeorm.io/docs/query-builder/select-query-builder
