import { Inject, Injectable } from '@nestjs/common';
import { generateText, streamText, type LanguageModel, type LanguageModelUsage } from 'ai';
import { LLM_MODEL } from './llm.constants';

export interface Consulta {
  instrucciones?: string; // el "system prompt"
  pregunta: string;
}

export interface Respuesta {
  texto: string;
  uso: { entrada?: number; salida?: number };
}

// Única puerta de la app hacia el modelo. El resto del código usa este service,
// nunca el AI SDK directamente: así timeouts, logs y costos se manejan en un solo lugar.
@Injectable()
export class LlmService {
  constructor(@Inject(LLM_MODEL) private readonly modelo: LanguageModel) {}

  async generar({ instrucciones, pregunta }: Consulta): Promise<Respuesta> {
    const resultado = await generateText({
      model: this.modelo,
      instructions: instrucciones,
      prompt: pregunta,
      maxRetries: 2,
      timeout: 30_000,
    });
    return { texto: resultado.text, uso: resumirUso(resultado.usage) };
  }

  // Devuelve el resultado en streaming: el controlador decide cómo enviarlo.
  // abortSignal corta la llamada al proveedor si el cliente se desconecta (y deja de costar).
  transmitir({ instrucciones, pregunta }: Consulta, abortSignal?: AbortSignal) {
    return streamText({
      model: this.modelo,
      instructions: instrucciones,
      prompt: pregunta,
      maxRetries: 2,
      timeout: 60_000,
      abortSignal,
    });
  }
}

function resumirUso(uso: LanguageModelUsage) {
  return { entrada: uso.inputTokens, salida: uso.outputTokens };
}
