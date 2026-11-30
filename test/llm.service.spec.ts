import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { LlmService } from '../src/llm/llm.service';

// Un modelo falso con respuesta fija: tests rápidos, gratis y deterministas.
function modeloFijo(texto: string) {
  return new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: 'text', text: texto }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 12, noCache: 12, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 5, text: 5, reasoning: 0 },
      },
      warnings: [],
    },
  });
}

describe('LlmService', () => {
  it('devuelve el texto y el uso de tokens', async () => {
    const llm = new LlmService(modeloFijo('¡Hola!'));
    const respuesta = await llm.generar({ pregunta: 'hola' });
    expect(respuesta).toEqual({ texto: '¡Hola!', uso: { entrada: 12, salida: 5 } });
  });

  it('envía las instrucciones como mensaje de sistema', async () => {
    const modelo = modeloFijo('ok');
    await new LlmService(modelo).generar({ instrucciones: 'Sé breve', pregunta: 'hola' });

    const [llamada] = modelo.doGenerateCalls;
    expect(llamada.prompt[0]).toMatchObject({ role: 'system', content: 'Sé breve' });
    expect(llamada.prompt.at(-1)).toMatchObject({ role: 'user' });
  });
});
