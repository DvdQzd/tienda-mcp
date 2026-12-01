import { MockEmbeddingModelV4 } from 'ai/test';
import { DIMENSION_EMBEDDINGS } from '../documentos/fragmento.entity';

// Embeddings de prueba, sin API: cada palabra marca 3 posiciones del vector (hashing).
// Dos textos que comparten palabras quedan cerca; sinónimos no ("plazo" ≠ "demora").
// Sirve para seguir el curso y para los tests. Un modelo real captura el significado.
export function crearEmbeddingsMock(): MockEmbeddingModelV4 {
  return new MockEmbeddingModelV4({
    provider: 'mock',
    modelId: 'bolsa-de-palabras-v2', // si cambias cómo se calcula, cambia el id: todo se re-vectoriza
    maxEmbeddingsPerCall: 100,
    doEmbed: async ({ values }) => ({
      embeddings: values.map(vectorizar),
      usage: { tokens: values.join(' ').split(/\s+/).length },
      warnings: [],
    }),
  });
}

const PALABRAS_VACIAS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'de', 'del', 'en', 'y', 'o', 'a', 'que', 'se',
  'con', 'por', 'para', 'es', 'su', 'al', 'lo', 'si', 'no', 'mi', 'me', 'te', 'tu',
]);

export function vectorizar(texto: string): number[] {
  const vector = new Array<number>(DIMENSION_EMBEDDINGS).fill(0);
  const palabras = texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^a-z0-9ñ]+/)
    .filter((p) => p.length > 2 && !PALABRAS_VACIAS.has(p));
  // Raíz muy simple: "cambios" y "cambio" cuentan como la misma palabra.
  // Cada palabra cuenta una vez (presencia), así los textos largos no dominan.
  const raices = new Set(palabras.map((p) => (p.length > 5 ? p.slice(0, 5) : p)));
  for (const raiz of raices) {
    // 3 posiciones con signo por palabra: si dos palabras chocan en una posición,
    // el ruido se diluye en vez de sumarse (feature hashing).
    for (let semilla = 0; semilla < 3; semilla++) {
      const h = hash(`${semilla}:${raiz}`);
      vector[h % DIMENSION_EMBEDDINGS] += h & 0x80000000 ? 1 : -1;
    }
  }
  const norma = Math.hypot(...vector) || 1;
  return vector.map((v) => v / norma);
}

function hash(texto: string): number {
  let h = 2166136261;
  for (const c of texto) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}
