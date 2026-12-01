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
