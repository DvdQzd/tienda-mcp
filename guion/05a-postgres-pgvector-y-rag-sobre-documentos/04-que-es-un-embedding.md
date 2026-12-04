# 5a.4 Qué es un embedding

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 8 min · código: rama `modulo-05a`

**Objetivo:** entender qué es un vector de embedding y dejar un `EmbeddingsService` inyectable, con su propio proveedor.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 5a.3.
- `.env` con `EMBEDDINGS_PROVIDER=mock` (o sin la variable).
- Una lámina con frases como puntos en un plano (paso 1).
- Archivos abiertos: `src/config/env.ts`, `src/llm/llm.module.ts`, `src/llm/llm.constants.ts`.

## En pantalla
1. La lámina: "¿cuánto demora el envío?" queda cerca de "plazos de despacho" y lejos de "cuidado de prendas". Un embedding es la lista de números que ubica a un texto en ese espacio, con cientos de dimensiones en vez de dos. La distancia coseno mide el ángulo entre dos vectores: 0 es "apuntan igual".
2. `env.ts`: agrega `EMBEDDINGS_PROVIDER` (`mock | openai | google`, por defecto `mock`) y `EMBEDDINGS_MODEL`, y un segundo `superRefine` que exige el modelo y la API key del proveedor de embeddings. Copia las dos variables a `.env.example`.
3. `llm.constants.ts`: un token nuevo, `EMBEDDING_MODEL`.
4. Crea `src/documentos/fragmento.entity.ts` solo con la constante (la entidad se completa en la 5a.6):
   ```ts
   // Dimensión de los embeddings. Cambiarla exige una migración y re-vectorizar todo.
   export const DIMENSION_EMBEDDINGS = 768;
   ```
5. `src/llm/embeddings-mock.ts`: `MockEmbeddingModelV4` con una bolsa de palabras. Cada palabra (sin tildes, sin palabras vacías, recortada a 5 letras) suma 1 en una posición del vector según un hash, y al final se normaliza.
6. `src/llm/embeddings.service.ts`: `vectorizar(textos)` con `embedMany` (para indexar) y `vectorizarUno(texto)` con `embed` (para buscar). Los dos piden `dimensions: DIMENSION_EMBEDDINGS` y `maxRetries: 2`.
7. `llm.module.ts`: `crearModeloEmbeddings(config)` con un `switch` (`openai` y `google` usan `.embedding(modelo)`; `mock` usa `crearEmbeddingsMock()`), el provider `EMBEDDING_MODEL` y `EmbeddingsService` en `providers` y `exports`.
8. Prueba la validación: en `.env` pon `EMBEDDINGS_PROVIDER=openai` sin nada más y corre `npm run start:dev`. La app no levanta y el error pide `EMBEDDINGS_MODEL` y `OPENAI_API_KEY`. Vuelve a `mock`.

## Decir sí o sí
- Anthropic no ofrece embeddings. Por eso `EMBEDDINGS_PROVIDER` es independiente de `AI_PROVIDER`: el chat puede ser Claude y los embeddings, OpenAI o Gemini.
- La dimensión (768) está fija en la columna de la base y se le pide al proveedor con `dimensions`. Elige un modelo que permita fijar la dimensión: si devuelve otro tamaño, el `INSERT` falla.
- Para indexar y para buscar se usa el mismo modelo. Vectores de modelos distintos no se pueden comparar, y cambiar de modelo obliga a re-vectorizar todo (lo resolvemos en la 5b.6).
- `EmbeddingsService` es, como `LlmService`, la única puerta al proveedor.
- El mock sirve para seguir el curso sin API key y para los tests, pero solo ve palabras en común: "plazo" y "demora" no se parecen para él. Un modelo real captura el significado.

## Cierre
- `npm run build` sin errores y la app arranca con `EMBEDDINGS_PROVIDER=mock`.
- "Ya podemos convertir texto en vectores. Pero, ¿qué texto? Un documento completo es demasiado. En la próxima lección lo cortamos en pedazos."

## A fondo

### Qué es un vector
Un vector es una lista ordenada de números. `[2, 1, 0]` es un vector de 3 dimensiones: puedes verlo como una flecha que parte del origen y llega al punto (2, 1, 0). Un embedding es lo mismo con 768 números. Nadie elige a mano qué significa cada posición: el modelo de embeddings aprendió a ubicar textos de modo que los que hablan de lo mismo queden cerca.

Tres operaciones bastan para entender todo el módulo:
- **Producto punto:** multiplicas posición a posición y sumas. `[2, 1, 0] · [4, 1, 1] = 8 + 1 + 0 = 9`.
- **Norma (largo):** la raíz del producto punto del vector consigo mismo. `|[2, 1, 0]| = √5 ≈ 2,236`.
- **Similitud coseno:** el producto punto dividido por el producto de las normas. Es el coseno del ángulo entre las dos flechas. Va de 1 (misma dirección) a -1 (direcciones opuestas).

pgvector define la **distancia coseno** como 1 menos la similitud coseno. Por eso va de 0 a 2: 0 es "apuntan igual", 1 es "perpendiculares, nada en común" y 2 es "opuestos". La frase de la lámina, "mide el ángulo", es una forma corta de decir que solo depende del ángulo: no es el ángulo en grados.

### Un ejemplo con tres dimensiones
Imagina un modelo de juguete con tres dimensiones: "despacho", "cambios" y "cuidado".

- Pregunta P, "¿cuánto demora el envío?": `[2, 1, 0]`.
- Fragmento F1, "Despacho — Plazos de entrega": `[4, 1, 1]`.
- Fragmento F2, "Cuidado de las prendas — Lavado": `[0, 1, 3]`.

P contra F1:
1. Producto punto: `2·4 + 1·1 + 0·1 = 9`.
2. Normas: `|P| = √5 ≈ 2,236` y `|F1| = √18 ≈ 4,243`. Su producto es `√90 ≈ 9,487`.
3. Similitud: `9 / 9,487 ≈ 0,949`. Distancia: `1 - 0,949 ≈ 0,051`. Muy cerca.

P contra F2:
1. Producto punto: `0 + 1 + 0 = 1`.
2. `|F2| = √10 ≈ 3,162`, y `|P| · |F2| = √50 ≈ 7,071`.
3. Similitud: `1 / 7,071 ≈ 0,141`. Distancia: `≈ 0,859`. Lejos.

Dos detalles que importan. Si duplicas P a `[4, 2, 0]`, la distancia a F1 sigue en 0,051: el coseno ignora el largo y solo mira la dirección. Y si un vector apunta justo al revés (`[-2, -1, 0]`), la distancia es 2. Con modelos reales, que usan números negativos, eso es posible; con el mock no, porque solo suma conteos positivos.

Que el coseno ignore el largo es una ventaja práctica. No dependes de que el proveedor entregue vectores normalizados (de largo 1), y un texto más largo no queda "más lejos" solo por tener más palabras.

### El mock, con números reales
`vectorizar()` del mock es una bolsa de palabras con hashing. Cada palabra se pasa a minúsculas, sin tildes, se descartan las de dos letras o menos y las de `PALABRAS_VACIAS`, y se recorta a 5 letras. El hash FNV-1a de esa raíz elige una de las 768 posiciones y le suma 1. Al final se divide por la norma, así que el vector queda de largo 1. Con vectores de largo 1, la distancia coseno es simplemente 1 menos el producto punto.

Ejemplo real de la 5a.7: "¿puedo cambiar la talla de un producto en oferta?" deja 5 raíces (`puedo`, `cambi`, `talla`, `produ`, `ofert`), cada una con valor `1/√5 ≈ 0,447`. El fragmento "Cambios y devoluciones — Productos en oferta" tiene 15 raíces. Cuatro aparecen dos veces (`cambi`, `produ`, `ofert`, `devol`) y once una vez, así que su norma es `√27 ≈ 5,196`. Comparten `cambi` (2), `produ` (2), `ofert` (2) y `talla` (1); `puedo` no calza con `puede`. Producto punto: `7 / (2,236 · 5,196) ≈ 0,602`. Distancia: `≈ 0,398`, el 0,40 que ves en pantalla.

El mock no tiene significado: solo cuenta palabras compartidas. Dos palabras distintas también pueden caer en la misma posición por colisión de hash. Con 768 posiciones y textos cortos pasa poco, pero pasa.

### Qué viaja al proveedor
`embed` y `embedMany` del AI SDK 7 reciben `model`, `value` o `values`, `dimensions` y `maxRetries` (por defecto 2). El SDK valida que `dimensions` sea un entero positivo y se lo pasa al proveedor. No comprueba el largo de lo que vuelve.

- Con OpenAI, `.embedding(modelo)` hace un `POST /embeddings` con `{ model, input: [...], encoding_format: 'float', dimensions: 768 }`. La respuesta trae `data[i].embedding` y `usage.prompt_tokens`.
- Con Google, una llamada `:embedContent` (un texto) o `:batchEmbedContents` (varios), con `outputDimensionality: 768`.

`embedMany` corta la lista en lotes según `maxEmbeddingsPerCall` del modelo: 2048 en OpenAI, 100 en Google y 100 en nuestro mock. Ojo: `MockEmbeddingModelV4` trae 1 por defecto, por eso el mock lo fija. Los vectores vuelven en el mismo orden que los textos, y por eso `indexar` puede usar `vectores[orden]`.

Según los metadatos del SDK, `text-embedding-3-small` (1536 por defecto) y `text-embedding-3-large` (3072) aceptan otra dimensión; `text-embedding-ada-002` no. No todos los modelos aceptan cualquier número: revisa la documentación del tuyo antes de elegir.

### Por qué 768 y por qué un proveedor aparte
La dimensión es un contrato entre tres lugares: la columna `vector(768)`, la constante `DIMENSION_EMBEDDINGS` y lo que devuelve el proveedor. Menos dimensiones ocupan menos espacio (pgvector guarda 4 bytes por dimensión más 8 de cabecera, unos 3 KB por fila con 768) y comparan más rápido. Más dimensiones pueden captar matices finos. 768 es un punto medio razonable, y queda bajo el máximo de 2000 dimensiones que pgvector acepta para indexar una columna `vector` con HNSW.

`EMBEDDING_MODEL` es un token distinto de `LLM_MODEL` porque son modelos distintos, a veces de empresas distintas. Anthropic no ofrece embeddings, así que con `AI_PROVIDER=anthropic` el chat es Claude y los embeddings salen de OpenAI o Google. El segundo `superRefine` de `env.ts` exige `EMBEDDINGS_MODEL` y la API key del proveedor de embeddings, y reutiliza `API_KEY_POR_PROVEEDOR`.

### Errores típicos
- `expected 768 dimensions, not 1536` al indexar: el modelo ignoró o no acepta `dimensions`. Es un error de pgvector al insertar.
- `different vector dimensions 768 and 1536` al buscar: la pregunta y los fragmentos salieron de modelos o configuraciones distintas.
- Un 502 con "Revisa AI_MODEL en tu .env" al indexar: lo arma `LlmErrorFilter` para cualquier 400 o 404 del proveedor. Si fallan los embeddings, revisa `EMBEDDINGS_MODEL`.
- Con `EMBEDDINGS_PROVIDER=openai` y sin key, la app no arranca: el mensaje de validación nombra `EMBEDDINGS_MODEL` y `OPENAI_API_KEY`.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/embeddings
- https://github.com/pgvector/pgvector
