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
      const llamada = llamarHerramienta(opciones);
      if (llamada) {
        return {
          content: [llamada],
          finishReason: { unified: 'tool-calls', raw: undefined },
          usage: uso(opciones, ''),
          warnings: [],
        };
      }
      const texto =
        opciones.responseFormat?.type === 'json' && opciones.responseFormat.schema
          ? JSON.stringify(rellenarSchema(opciones.responseFormat.schema, ultimaPregunta(opciones)))
          : responder(opciones);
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

function ultimaPregunta(opciones: LanguageModelV4CallOptions): string {
  const ultimoUsuario = [...opciones.prompt].reverse().find((m) => m.role === 'user');
  return (
    ultimoUsuario?.content
      .map((parte) => (parte.type === 'text' ? parte.text : ''))
      .join(' ')
      .trim() ?? ''
  );
}

function responder(opciones: LanguageModelV4CallOptions): string {
  const ultimo = opciones.prompt.at(-1);
  if (ultimo?.role === 'tool') {
    const resultados = ultimo.content.flatMap((parte) =>
      parte.type === 'tool-result' ? [parte] : [],
    );
    const resumen = resultados
      .map((r) => {
        const valor = r.output.type === 'json' ? r.output.value : undefined;
        const cantidad = Array.isArray(valor) ? `${valor.length} resultados` : r.output.type;
        return `${r.toolName} (${cantidad})`;
      })
      .join(', ');
    return `[mock] Consulté: ${resumen}. Con un modelo real, aquí va la respuesta redactada.`;
  }
  return `[mock] Recibí tu pregunta: «${ultimaPregunta(opciones)}». Configura AI_PROVIDER para usar un modelo real.`;
}

// Con herramientas disponibles y sin resultados todavía, el mock llama a la primera
// herramienta (con la entrada que logre armar). Así se ve el loop sin API key.
function llamarHerramienta(opciones: LanguageModelV4CallOptions) {
  const primera = opciones.tools?.find((t) => t.type === 'function');
  if (!primera || primera.type !== 'function' || opciones.prompt.at(-1)?.role !== 'user') {
    return undefined;
  }
  return {
    type: 'tool-call' as const,
    toolCallId: `mock-${Date.now()}`,
    toolName: primera.name,
    input: JSON.stringify(rellenarSchema(primera.inputSchema, ultimaPregunta(opciones))),
  };
}

// Cuando se pide JSON, el mock imita a un modelo de forma muy básica:
// elige los valores de un enum que aparecen tal cual en el texto y toma el primer número.
// Un modelo real entiende "plomo" o "35 lucas"; el mock no (salvo "lucas"/"mil").
interface PropiedadSchema {
  type?: string;
  enum?: string[];
  default?: unknown;
}
function rellenarSchema(schema: unknown, texto: string): Record<string, unknown> {
  const propiedades = (schema as { properties?: Record<string, PropiedadSchema> }).properties ?? {};
  const palabras = new Set(normalizar(texto).split(/[^a-z0-9]+/));
  const resultado: Record<string, unknown> = {};

  for (const [nombre, prop] of Object.entries(propiedades)) {
    if (prop.enum) {
      const valor = prop.enum.find((v) => palabras.has(normalizar(v)));
      if (valor !== undefined) resultado[nombre] = valor;
    } else if (prop.type === 'number' || prop.type === 'integer') {
      const numero = /(\d[\d.]*)\s*(lucas|mil)?/i.exec(texto);
      if (numero) {
        const base = Number(numero[1].replace(/\./g, ''));
        resultado[nombre] = numero[2] ? base * 1000 : base;
      }
    } else if (prop.default !== undefined) {
      resultado[nombre] = prop.default;
    }
  }
  return resultado;
}

function normalizar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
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
