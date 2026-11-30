import type { LanguageModelV4GenerateResult } from '@ai-sdk/provider';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ExtraccionFallidaError, LlmService } from '../src/llm/llm.service';

const schema = z.object({
  talla: z.enum(['S', 'M', 'L', 'XL']).optional(),
  precioMaxClp: z.number().int().positive().optional(),
});

const respuesta = (text: string): LanguageModelV4GenerateResult => ({
  content: [{ type: 'text', text }],
  finishReason: { unified: 'stop', raw: undefined },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  warnings: [],
});

describe('LlmService.extraer', () => {
  it('devuelve el objeto cuando el modelo cumple el schema', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: respuesta('{"talla":"L","precioMaxClp":35000}'),
    });
    const filtros = await new LlmService(modelo).extraer({ schema, texto: 'talla L, 35 lucas' });
    expect(filtros).toEqual({ talla: 'L', precioMaxClp: 35000 });
  });

  it('envía el schema al modelo como formato JSON', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: respuesta('{}') });
    await new LlmService(modelo).extraer({ schema, texto: 'hola' });
    const formato = modelo.doGenerateCalls[0].responseFormat;
    expect(formato).toMatchObject({ type: 'json' });
    expect(JSON.stringify(formato)).toContain('"enum":["S","M","L","XL"]');
  });

  it('si la primera respuesta no cumple, le pide corregir y usa la segunda', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [respuesta('{"talla":"XXL"}'), respuesta('{"talla":"XL"}')],
    });
    const filtros = await new LlmService(modelo).extraer({ schema, texto: 'talla XXL' });

    expect(filtros).toEqual({ talla: 'XL' });
    const segundaLlamada = modelo.doGenerateCalls[1].prompt;
    expect(segundaLlamada.at(-2)).toMatchObject({ role: 'assistant' });
    expect(JSON.stringify(segundaLlamada.at(-1))).toContain('no cumple el formato');
  });

  it('si nunca cumple, lanza ExtraccionFallidaError con lo que respondió', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [respuesta('no sé'), respuesta('tampoco')],
    });
    const intento = new LlmService(modelo).extraer({ schema, texto: '???' });

    await expect(intento).rejects.toBeInstanceOf(ExtraccionFallidaError);
    await expect(intento).rejects.toMatchObject({ respuestaDelModelo: 'tampoco' });
    expect(modelo.doGenerateCalls).toHaveLength(2);
  });

  it('los errores del proveedor no se reintentan como errores de formato', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new APICallError({
          message: 'invalid x-api-key',
          url: 'https://api.ejemplo.com',
          requestBodyValues: {},
          statusCode: 401,
          isRetryable: false,
        });
      },
    });
    await expect(new LlmService(modelo).extraer({ schema, texto: 'hola' })).rejects.toBeInstanceOf(
      APICallError,
    );
  });
});
