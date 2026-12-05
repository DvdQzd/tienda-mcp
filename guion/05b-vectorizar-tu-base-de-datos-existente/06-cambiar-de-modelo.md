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

## A fondo

### Por qué no se pueden mezclar vectores de modelos distintos
Cada modelo de embeddings aprende su propio sistema de coordenadas. La posición 17 del vector puede significar algo vagamente relacionado con "ropa de invierno" en un modelo y nada parecido en otro. Que los dos devuelvan 768 números no los hace comparables. Pasa incluso entre dos versiones del mismo proveedor.

Lo peligroso es que falla en silencio. `<=>` entre un vector del modelo A y uno del modelo B devuelve un número válido, sin error. Solo que ese número no significa nada, y las recomendaciones empeoran sin que ningún log lo diga.

### Qué guarda `idModelo`
```ts
return typeof m === 'string' ? m : `${m.provider}/${m.modelId}`;
```

El tipo `EmbeddingModel` del AI SDK 7 acepta un string (un id que resuelve el proveedor global) o un objeto de modelo. Con un objeto, `provider` lo define cada paquete. En las versiones instaladas:

- Mock: `mock/bolsa-de-palabras-v2`.
- OpenAI (`createOpenAI(...).embedding(modelo)`): `openai.embedding/<modelo>`.
- Google (`createGoogleGenerativeAI(...).embedding(modelo)`): `google.generative-ai/<modelo>`.

Este id no captura todo. Si usas el mismo modelo pidiendo otra cantidad de dimensiones, el id es el mismo. Aquí no pasa porque `dimensions: 768` está fijo en `EmbeddingsService` y en la columna. Si el proveedor cambia el modelo detrás del mismo nombre, tampoco te enteras.

### `IS DISTINCT FROM` en vez de `<>`
Postgres usa lógica de tres valores. `NULL <> 'mock/bolsa-de-palabras-v2'` no es `true`: es `NULL`, y un `WHERE` con `NULL` descarta la fila. `IS DISTINCT FROM` trata NULL como un valor más: `NULL IS DISTINCT FROM 'x'` es `true`.

En `productos` no cambiaría el resultado, porque una fila sin modelo tampoco tiene vector y la toma `embedding IS NULL`. En `documentos` es indispensable. Las políticas indexadas en el 5a tienen `embedding_modelo` en NULL (la columna nació en la 5b.3). Con `<>`, `desactualizados()` no las contaría y nunca se re-indexarían.

`desactualizados()` hace dos consultas: el total y los que tienen otro modelo. Devuelve `true` si no hay documentos o si alguno quedó viejo. En ese caso, `DocumentosSeed` re-indexa toda la carpeta: son 5 archivos y no vale la pena hacerlo uno por uno.

### Por qué el mock "cambió de modelo"
El mock v1 sumaba 1 en una posición por cada aparición de una raíz. El v2 cambia dos cosas:

- **Presencia, no conteo.** Las raíces pasan por un `Set`: una palabra repetida cuenta una vez. Así un texto largo no domina solo por repetir.
- **3 posiciones con signo por palabra.** Es feature hashing: cada raíz marca 3 posiciones, con +1 o -1 según un bit del hash. Si dos palabras distintas chocan en una posición, a veces se cancelan en vez de sumarse, y el ruido se diluye.

El mismo texto produce otro vector. Es, en todo sentido, otro modelo. Por eso cambia el `modelId`. Si cambias el algoritmo y te olvidas del id, `pendientes()` no ve nada raro y conviven vectores v1 y v2 sin aviso.

### El script: Nest sin HTTP
`NestFactory.createApplicationContext(AppModule)` construye el mismo contenedor de dependencias que la app, pero sin servidor HTTP. Inicializa todo igual que la app: TypeORM conecta y corre las migraciones pendientes, y se ejecutan los hooks de ciclo de vida (los `onApplicationBootstrap` de los seeds y el registro de listeners). `app.get(ProductosVectorizacion)` busca la instancia en cualquier módulo.

`await app.close()` al final no es decoración. Cierra el pool de conexiones de Postgres. Sin eso, los sockets abiertos mantienen vivo el event loop y el script no termina.

`npm run vectorizar -- 10` pasa `10` como `process.argv[2]`. El `--` le dice a npm que lo que sigue es para el script, no para npm.

### Por qué el import va primero
El problema: `ProductosSeed` también lanza un backfill al arrancar si `VECTORIZAR_AL_ARRANCAR` es `true`. Dentro del script, eso sería un segundo backfill en paralelo con el del script, pagando dos veces.

La solución depende del orden de evaluación:

1. `import './sin-vectorizar-al-arrancar'` se evalúa primero y deja `process.env.VECTORIZAR_AL_ARRANCAR = 'false'`.
2. Recién después se evalúa `app.module.ts`, y con él `ConfigModule.forRoot(...)`, que lee el `.env` y valida.
3. `@nestjs/config` mezcla los valores con prioridad para `process.env`: en el código de la versión instalada es `{ ...config, ...env }`, con `config` el archivo `.env` y `env` una copia de `process.env`. El `'false'` del paso 1 le gana al `true` del `.env`.

Si pusieras la asignación dentro de `main()`, ya sería tarde: `ConfigModule.forRoot()` corre al cargar el módulo, antes de `main()`.

### Estimar el costo antes de cambiar
Los proveedores cobran por token de entrada. La cuenta es filas × tokens promedio del texto. Para estimar tokens, una regla gruesa es dividir los caracteres por 4; en español suele dar algo más. El texto de `LIN-BEI-M` tiene unos 140 caracteres, unos 35 a 45 tokens. Con 59 productos es nada. Con un millón son decenas de millones de tokens: haz la cuenta con el precio vigente del modelo.

Con la deduplicación de la 5b.2 (no implementada), pagarías por textos distintos, no por SKU.

### En el lugar o lado a lado
Este módulo cambia de modelo "en el lugar": las mismas columnas se van sobrescribiendo. Mientras corre el backfill, `buscar()` muestra solo los productos ya re-vectorizados (filtra `embedding_modelo = :modelo`). La búsqueda queda incompleta un rato.

La alternativa es "lado a lado" (al estilo blue/green): una columna `embedding_v2` con su propio índice, backfill en segundo plano mientras la búsqueda sigue usando la columna vieja, cambio de lectura cuando termina y borrado de la vieja al final. Es más trabajo, pero sin degradación. Con 59 productos no se justifica; con un catálogo grande y búsquedas críticas, sí.

### Errores típicos
- **El script corre código viejo**: `npm run vectorizar` ejecuta `dist/`. Sin `npm run build` antes, corres la versión anterior.
- **`Cannot find module '.../dist/scripts/vectorizar-productos.js'`**: lo mismo, falta compilar.
- **El script no termina**: falta `await app.close()`.
- **Dos backfills a la vez en el log**: el import de `sin-vectorizar-al-arrancar` no es el primero, o la app está corriendo en otra terminal.
- **Cambiaste el algoritmo del mock y los tests de búsqueda fallan raro**: olvidaste cambiar el `modelId`.
- **Un modelo nuevo con 1536 dimensiones**: el `UPDATE` falla por dimensión. Hay que pedir 768 (si el modelo lo permite) o migrar la columna y el índice.

### Para leer más
- https://docs.nestjs.com/standalone-applications
- https://www.postgresql.org/docs/current/functions-comparison.html
- https://ai-sdk.dev/docs/ai-sdk-core/embeddings
