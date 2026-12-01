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
