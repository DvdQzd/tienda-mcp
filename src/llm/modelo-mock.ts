import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

// Modelo de prueba: no llama a ninguna API, responde un eco de la pregunta.
// Sirve para seguir el curso sin API key y para los tests.
export function crearModeloMock(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: 'eco',
    doGenerate: async (opciones) => {
      const texto = responder(opciones);
      return {
        content: [{ type: 'text', text: texto }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: uso(opciones, texto),
        warnings: [],
      };
    },
    doStream: async (opciones) => {
      const texto = responder(opciones);
      const palabras = texto.split(/(?<= )/); // conserva los espacios
      return {
        stream: simulateReadableStream({
          chunkDelayInMs: 30,
          chunks: [
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 't1' },
            ...palabras.map((delta) => ({ type: 'text-delta' as const, id: 't1', delta })),
            { type: 'text-end', id: 't1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: undefined },
              usage: uso(opciones, texto),
            },
          ],
        }),
      };
    },
  });
}

function responder(opciones: LanguageModelV4CallOptions): string {
  const ultimoUsuario = [...opciones.prompt].reverse().find((m) => m.role === 'user');
  const pregunta =
    ultimoUsuario?.content
      .map((parte) => (parte.type === 'text' ? parte.text : ''))
      .join(' ')
      .trim() ?? '';
  return `[mock] Recibí tu pregunta: «${pregunta}». Configura AI_PROVIDER para usar un modelo real.`;
}

// Conteo aproximado (palabras) solo para que el uso no venga vacío.
function uso(opciones: LanguageModelV4CallOptions, salida: string): LanguageModelV4Usage {
  const entrada = JSON.stringify(opciones.prompt).split(/\s+/).length;
  const tokensSalida = salida.split(/\s+/).length;
  return {
    inputTokens: { total: entrada, noCache: entrada, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: tokensSalida, text: tokensSalida, reasoning: 0 },
  };
}
