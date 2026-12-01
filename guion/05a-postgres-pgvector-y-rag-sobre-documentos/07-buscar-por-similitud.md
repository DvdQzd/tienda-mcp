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
