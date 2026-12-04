# 5a.7 Buscar por similitud

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 10 min · código: rama `modulo-05a`

**Objetivo:** encontrar los fragmentos más cercanos a una pregunta con `<=>` y descartar los que no tienen relación.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 5a.6, con las políticas indexadas (20 fragmentos).
- `docker compose up -d` y la app corriendo con `npm run start:dev`.
- `.env` con `EMBEDDINGS_PROVIDER=mock` para la primera parte.
- Para el final (opcional): un proveedor real de embeddings listo para cambiar en `.env` (`EMBEDDINGS_PROVIDER`, `EMBEDDINGS_MODEL` y su API key).
- Archivos abiertos: `src/documentos/documentos.service.ts`, `src/documentos/documentos.controller.ts`.

## En pantalla
1. En `documentos.service.ts` agrega la interfaz `ResultadoBusqueda` (`titulo`, `slug`, `texto`, `distancia`) y la constante `DISTANCIA_MAXIMA = 0.8`.
2. Agrega `buscar(pregunta, k = 4)`:
   ```ts
   const vector = await this.embeddings.vectorizarUno(pregunta);
   const filas: ResultadoBusqueda[] = await this.db.query(
     `SELECT d.titulo, d.slug, f.texto, f.embedding <=> $1 AS distancia
        FROM fragmentos f
        JOIN documentos d ON d.id = f.documento_id
       ORDER BY f.embedding <=> $1
       LIMIT $2`,
     [`[${vector.join(',')}]`, k],
   );
   return filas
     .map((f) => ({ ...f, distancia: Number(f.distancia) }))
     .filter((f) => f.distancia <= DISTANCIA_MAXIMA);
   ```
3. En el controlador agrega `GET /documentos/buscar?q=...`, que llama a `buscar(q)` sin pasar por el modelo:
   - `q` se valida con `ZodValidationPipe` y `z.object({ q: z.string().trim().min(3).max(500) })`: cada búsqueda paga un embedding, así que el texto va acotado (`q=a`, o `q` repetido, responden 400).
   - `@UseFilters(LlmErrorFilter)` en la clase: si el proveedor de embeddings rechaza la key o limita, responde 502 o 429 claros, igual que el asistente.
4. Una pregunta que sí está en las políticas:
   ```bash
   curl -sG localhost:3000/documentos/buscar --data-urlencode 'q=¿puedo cambiar la talla de un producto en oferta?'
   ```
   Primero "Cambios y devoluciones — Productos en oferta" con distancia 0,40. Después "Cambio de talla o color" (0,65), "Cómo pedir un cambio" (0,66) y "Guía de tallas — Medidas de los polerones" (0,72).
5. Una que no tiene nada que ver: `q=zapatillas` devuelve `[]`. Sin palabras en común, la distancia es 1 y el umbral la descarta.
6. El límite del mock: `q=¿cuánto demora el despacho a Punta Arenas?` devuelve "Despacho — Costo del despacho" (0,74) y "Dirección incorrecta o nadie en casa" (0,80), pero no "Plazos de entrega" (0,90, sobre el umbral). El mock no sabe que Punta Arenas está en Magallanes, ni que "demora" tiene que ver con "plazo".
7. Opcional, con un modelo real: cambia `EMBEDDINGS_PROVIDER` y `EMBEDDINGS_MODEL` en `.env`, reinicia, re-indexa con `POST /documentos/indexar` y la `x-staff-key`, y repite el paso 6. Compara las distancias y fíjate si 0,8 sigue sirviendo como umbral. Al terminar, vuelve a `mock` y re-indexa.

## Decir sí o sí
- `<=>` es la distancia coseno de pgvector: 0 es idéntico, 1 es sin relación y 2 es opuesto.
- `ORDER BY embedding <=> $1 LIMIT k` es la forma de consulta que aprovecha el índice HNSW.
- El vector viaja como parámetro (`$1`), igual que cualquier dato del usuario: nunca pegado en el SQL.
- Sin umbral, la búsqueda siempre devuelve k fragmentos, aunque no tengan nada que ver, y el modelo va a responder con ese contexto equivocado.
- El umbral (`DISTANCIA_MAXIMA`) depende del modelo de embeddings: 0,8 está calibrado para el mock. Con un modelo real, calíbralo con preguntas reales.
- Si cambias de modelo de embeddings, re-indexa antes de buscar: comparar la pregunta con vectores de otro modelo da resultados sin sentido, sin ningún error.

## Cierre
- La búsqueda del paso 4 devuelve primero "Productos en oferta" y `q=zapatillas` devuelve `[]`. `npm run build` sin errores.
- "La búsqueda funciona sola. En la próxima lección se la entregamos al asistente como herramienta: eso es RAG."

## A fondo

### Qué hace Postgres con la consulta
`buscar` manda dos parámetros: el vector como texto `[0.12,0,0.44,...]` y `k`. El driver `pg` no sabe nada de pgvector. Si le pasaras el `number[]` directo, lo convertiría en un arreglo de Postgres (`{0.12,0,...}`) y pgvector lo rechazaría con un error de sintaxis del tipo `vector`. Por eso el código arma el texto con corchetes. TypeORM hace esa misma conversión solo cuando inserta por la entidad, no en `db.query`.

Postgres deduce que `$1` es un `vector` porque aparece al lado de `f.embedding <=>`. Después calcula la distancia para cada fragmento, ordena de menor a mayor y corta en `LIMIT 4`. La distancia se calcula dos veces en el texto (en el `SELECT` y en el `ORDER BY`), pero eso no cambia el resultado.

La columna `distancia` es `double precision`, y `pg` ya la convierte a `number`. El `Number(f.distancia)` es defensivo: no hace daño y protege si algún día cambia el tipo.

### Cuándo se usa el índice
Para que el planificador considere el índice HNSW, la consulta tiene que ordenar por la distancia con el mismo operador del índice (`<=>` con `vector_cosine_ops`) y tener `LIMIT`. Esta consulta cumple las dos cosas.

Que pueda usarlo no significa que lo use. Con 20 filas, recorrer la tabla entera es baratísimo, y la documentación de pgvector advierte que con tablas chicas un recorrido secuencial puede ser más rápido. Lo más probable es que hoy Postgres haga `Seq Scan` y ordene, y entonces la búsqueda es exacta. No lo verifiqué con `EXPLAIN` en esta base. Para mirarlo tú:

```sql
EXPLAIN SELECT id FROM fragmentos
 ORDER BY embedding <=> (SELECT embedding FROM fragmentos WHERE id = 1)
 LIMIT 4;
```

Si quieres ver el plan con el índice, pgvector sugiere desactivar el recorrido secuencial solo dentro de una transacción: `BEGIN; SET LOCAL enable_seqscan = off;`, el `EXPLAIN`, y `COMMIT`.

### `hnsw.ef_search` y los resultados que faltan
Al consultar, HNSW mantiene una lista de candidatos de tamaño `hnsw.ef_search`, 40 por defecto. Más grande da mejor recall y consultas más lentas. Se cambia por sesión con `SET hnsw.ef_search = 100`, o solo para una transacción con `SET LOCAL`.

Dos consecuencias que vas a encontrar en el módulo 5b:
- El índice entrega como mucho del orden de `ef_search` candidatos. Con `LIMIT 4` sobra; con `LIMIT 100` y el valor por defecto, podrías recibir menos filas.
- Con índices aproximados, un `WHERE` se aplica después de recorrer el índice. La documentación de pgvector da el ejemplo: si la condición deja pasar el 10 % de las filas, con `ef_search` 40 recibes en promedio 4 resultados. Las versiones 0.8 en adelante tienen búsquedas iterativas (`SET hnsw.iterative_scan = strict_order`) que siguen recorriendo el índice hasta juntar suficientes.

La imagen `pgvector/pgvector:pg16` trae la versión que había cuando la descargaste. Para saber cuál tienes: `SELECT extversion FROM pg_extension WHERE extname = 'vector';`.

Aquí no hay `WHERE` en el SQL: el umbral se aplica en JavaScript, sobre los 4 que vuelven. Podría ir en SQL (`WHERE f.embedding <=> $1 <= 0.8`), pero en JavaScript la consulta queda simple y puedes ver las distancias de lo que descartas mientras calibras.

### El umbral, con los números del mock
Estas son las distancias reales de los ejemplos de la lección:

| Pregunta | Fragmento | Distancia |
| --- | --- | --- |
| ¿puedo cambiar la talla de un producto en oferta? | Productos en oferta | 0,398 |
| (la misma) | Cambio de talla o color | 0,648 |
| (la misma) | Medidas de los polerones | 0,717 |
| ¿cuánto demora el despacho a Punta Arenas? | Costo del despacho | 0,737 |
| (la misma) | Dirección incorrecta o nadie en casa | 0,798 |
| (la misma) | Plazos de entrega | 0,903 |
| zapatillas | cualquiera | 1,000 |

Fíjate en que "Dirección incorrecta" entra por dos milésimas. El umbral es una decisión con costo en los dos sentidos:
- **Muy alto:** pasan fragmentos sin relación, y el modelo responde con contexto equivocado.
- **Muy bajo:** se descarta el fragmento correcto, y el asistente dice "no sé" cuando sí sabía.

Cada modelo de embeddings reparte las distancias de forma distinta, así que 0,8 no se puede copiar a otro modelo. Para calibrar, usa las mismas preguntas reales de la 5a.5: mira la distancia del fragmento correcto y la del primer fragmento irrelevante, y pon el umbral entre medio.

### Un caso borde: la pregunta sin palabras útiles
`GET /documentos/buscar?q=que` pasa la validación (3 caracteres), pero "que" es una palabra vacía del mock. El vector queda en ceros. La distancia coseno divide por las normas, y con norma 0 el resultado de pgvector es `NaN`. En Postgres, `NaN` se ordena después de todos los números, y en JavaScript `NaN <= 0.8` es falso, así que el filtro lo descarta y la respuesta es `[]`. Con un modelo real no pasa, porque nunca devuelve un vector de ceros. La documentación de pgvector agrega que los vectores de ceros no se indexan para distancia coseno.

### Errores típicos
- `different vector dimensions 768 and 1536`: indexaste con un modelo y buscas con otro. Re-indexa.
- Resultados absurdos sin ningún error: mismo largo de vector, pero distinto modelo. Por ejemplo, cambiaste `EMBEDDINGS_MODEL` y no re-indexaste.
- Siempre `[]`: el umbral es muy bajo para tu modelo, o la tabla `fragmentos` está vacía.
- 400 con `q=a`: es la validación de Zod, a propósito.
- 502 o 429: el proveedor de embeddings rechazó la key o limitó. Lo traduce `LlmErrorFilter`.

### Para leer más
- https://github.com/pgvector/pgvector
- https://www.postgresql.org/docs/16/using-explain.html
- https://arxiv.org/abs/1603.09320
