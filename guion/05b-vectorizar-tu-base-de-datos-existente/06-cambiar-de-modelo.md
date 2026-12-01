# 5b.6 Cambiar de modelo

> Módulo 5b · Vectorizar tu base de datos existente · 10 min · código: rama `modulo-05b`

**Objetivo:** guardar con qué modelo se generó cada vector, para que un cambio de modelo deje todo pendiente, y re-vectorizar con un script fuera del servidor.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.5 (todo vectorizado con `mock/bolsa-de-palabras`).
- `docker compose up -d`. En el `.env`: `EMBEDDINGS_PROVIDER=mock` y **`VECTORIZAR_AL_ARRANCAR=false`** (para que el arranque no vectorice y se vea todo pendiente).
- Abiertos: `src/llm/embeddings-mock.ts`, `src/documentos/documento.entity.ts`, `src/documentos/documentos.service.ts`, `src/documentos/documentos.seed.ts`, `package.json`.

## En pantalla
1. Recordar `idModelo` (5b.4) y la condición de `pendientes()`: `embedding_modelo IS DISTINCT FROM :modelo`. Un cambio de modelo deja todas las filas pendientes sin tocar la base.
2. Lo mismo para las políticas:
   - `documento.entity.ts`: columna `embeddingModelo` (`embedding_modelo`, ya creada por la migración de la 5b.3).
   - `DocumentosService.indexar()`: el upsert guarda `embeddingModelo: this.embeddings.idModelo`.
   - Reemplazar `cantidad()` por `desactualizados()`: `true` si no hay documentos o si alguno tiene `embedding_modelo IS DISTINCT FROM` el actual.
   - `DocumentosSeed`: `if (await this.documentos.desactualizados()) await this.documentos.indexarCarpeta();`
3. Cambiar de modelo de verdad: mejorar el mock. En `embeddings-mock.ts`, cada palabra cuenta una vez (presencia) y marca 3 posiciones con signo, para que los choques de hashing se diluyan. Como cambia cómo se calcula, cambia el id:
   ```ts
   modelId: 'bolsa-de-palabras-v2', // si cambias cómo se calcula, cambia el id: todo se re-vectoriza
   ```
4. Reiniciar `npm run start:dev`. En el log, las 5 políticas se re-indexan solas (`Indexado "…" (N fragmentos)`).
5. `curl -s localhost:3000/productos/vectorizacion` → `"modelo":"mock/bolsa-de-palabras-v2"`, `"pendientes":59`.
6. El script. Crear `src/scripts/sin-vectorizar-al-arrancar.ts` (una línea: `process.env.VECTORIZAR_AL_ARRANCAR = 'false'`) y `src/scripts/vectorizar-productos.ts`, que lo importa **primero** y después levanta Nest sin HTTP:
   ```ts
   const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'warn', 'error'] });
   const vectorizacion = app.get(ProductosVectorizacion);
   console.log('Antes:', await vectorizacion.estado());
   const resultado = await vectorizacion.backfill({ tamanoLote: Number(process.argv[2] ?? 50) });
   ```
   En `package.json`: `"vectorizar": "node dist/scripts/vectorizar-productos.js"`.
7. Detener la app (para que no se mezclen los logs) y correr:
   ```bash
   npm run build && npm run vectorizar -- 10
   ```
   → `Antes:` con 59 pendientes, `Lote 1` a `Lote 6`, `Resultado: { modelo: 'mock/bolsa-de-palabras-v2', procesados: 59, lotes: 6 }` y `Después:` con `pendientes: 0`.
8. Volver a dejar `VECTORIZAR_AL_ARRANCAR=true` en el `.env`.

## Decir sí o sí
- Comparar vectores de modelos distintos no tiene sentido, aunque tengan la misma dimensión: cada modelo ordena el espacio a su manera. Por eso cada vector guarda `proveedor/modelo`.
- Cambiar de modelo no requiere un script especial de migración: basta con que `pendientes()` compare el modelo. El mismo backfill de siempre hace el trabajo.
- Mientras el backfill no termina, en la tabla conviven vectores de los dos modelos. Por eso, apenas cambias el modelo, corres el script, y en una tienda grande lo haces en un horario tranquilo.
- Antes de cambiar de modelo, estima el costo: cantidad de filas por tokens promedio del texto.
- Con millones de filas, el backfill va en un script (`createApplicationContext`), no en un request HTTP ni en el arranque. El script apaga `VECTORIZAR_AL_ARRANCAR` antes de importar la app, para que Nest no lance un segundo backfill en paralelo con el suyo.

## Cierre
- `npm run vectorizar` termina con `pendientes: 0` y `GET /productos/vectorizacion` muestra el modelo `v2`.
- "Los vectores están al día y sabemos de qué modelo son. Ahora sí: a buscar por significado, sin perder los filtros exactos."
