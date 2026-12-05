import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  generateText,
  isStepCount,
  NoObjectGeneratedError,
  Output,
  streamText,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolSet,
} from 'ai';
import type { z } from 'zod';
import { LLM_MODEL } from './llm.constants';

export interface Consulta {
  instrucciones?: string; // el "system prompt"
  pregunta: string;
}

export interface Respuesta {
  texto: string;
  uso: { entrada?: number; salida?: number };
}

export interface Extraccion<S extends z.ZodType> {
  schema: S;
  instrucciones?: string;
  texto: string;
  reintentos?: number; // cuántas veces le pedimos al modelo que corrija su respuesta
}

export interface Conversacion {
  instrucciones?: string;
  pregunta: string;
  herramientas: ToolSet;
  maxPasos?: number; // límite de vueltas modelo → herramienta → modelo
}

export interface PasoHerramienta {
  herramienta: string;
  entrada: unknown;
  ok: boolean;
}

export interface RespuestaConHerramientas extends Respuesta {
  completa: boolean; // false si se cortó por el límite de pasos o el texto quedó truncado
  pasos: PasoHerramienta[];
}

// El modelo respondió, pero ni corrigiendo cumplió el formato.
// Quien llama decide el plan B (no es un error del proveedor).
export class ExtraccionFallidaError extends Error {
  override name = 'ExtraccionFallidaError';
  constructor(
    message: string,
    readonly respuestaDelModelo?: string,
  ) {
    super(message);
  }
}

// Única puerta de la app hacia el modelo. El resto del código usa este service,
// nunca el AI SDK directamente: así timeouts, logs y costos se manejan en un solo lugar.
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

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

  // El modelo puede llamar herramientas, leer sus resultados y seguir, hasta responder
  // o hasta llegar a maxPasos (para que una conversación no se coma el presupuesto).
  async conversar({
    instrucciones,
    pregunta,
    herramientas,
    maxPasos = 5,
  }: Conversacion): Promise<RespuestaConHerramientas> {
    const resultado = await generateText({
      model: this.modelo,
      instructions: instrucciones,
      prompt: pregunta,
      tools: herramientas,
      stopWhen: isStepCount(maxPasos),
      maxRetries: 2,
      timeout: 60_000,
    });

    const pasos = resultado.steps.flatMap((paso) =>
      paso.content.flatMap((parte) =>
        parte.type === 'tool-result' || parte.type === 'tool-error'
          ? [{ herramienta: parte.toolName, entrada: parte.input, ok: parte.type === 'tool-result' }]
          : [],
      ),
    );
    pasos.forEach((p) => this.logger.log(`tool ${p.herramienta} ${p.ok ? 'ok' : 'falló'}`));

    return {
      texto: resultado.text,
      // Si el último paso todavía pedía herramientas, se cortó por el límite de pasos;
      // 'length' o 'content-filter' = el texto quedó truncado o bloqueado.
      completa: !['tool-calls', 'length', 'content-filter'].includes(resultado.finishReason),
      pasos,
      uso: resumirUso(resultado.usage), // suma de todos los pasos
    };
  }

  // Convierte texto libre en un objeto que cumple el schema, o falla con ExtraccionFallidaError.
  async extraer<S extends z.ZodType>({
    schema,
    instrucciones,
    texto,
    reintentos = 1,
  }: Extraccion<S>): Promise<z.infer<S>> {
    const mensajes: ModelMessage[] = [{ role: 'user', content: texto }];

    for (let intento = 0; ; intento++) {
      try {
        const resultado = await generateText({
          model: this.modelo,
          instructions: instrucciones,
          messages: mensajes,
          output: Output.object({ schema }),
          // OpenAI usa por defecto un modo estricto que exige que todos los campos sean
          // obligatorios, y nuestros filtros son opcionales. Sin modo estricto, si el modelo
          // no cumple el schema, lo corrige el reintento de abajo (igual que con los demás).
          providerOptions: { openai: { strictJsonSchema: false } },
          maxRetries: 2,
          timeout: 30_000,
        });
        return resultado.output as z.infer<S>;
      } catch (error) {
        // Errores de red o de API key no se corrigen pidiéndole otra cosa al modelo.
        if (!NoObjectGeneratedError.isInstance(error)) throw error;

        const causa = error.cause instanceof Error ? error.cause.message : error.message;
        const motivo = causa.slice(0, 500); // acotado: va al log y de vuelta al modelo
        this.logger.warn(`Salida inválida (intento ${intento + 1}): ${motivo}`);
        if (intento >= reintentos) {
          throw new ExtraccionFallidaError(motivo, error.text);
        }
        // Le mostramos su respuesta y el error, y le pedimos que corrija.
        // Un mensaje del asistente vacío no es válido en todos los proveedores: solo si hubo texto.
        if (error.text) mensajes.push({ role: 'assistant', content: error.text });
        mensajes.push({
          role: 'user',
          content: `Esa respuesta no cumple el formato pedido (${motivo}). Responde de nuevo solo con el objeto correcto.`,
        });
      }
    }
  }
}

function resumirUso(uso: LanguageModelUsage) {
  return { entrada: uso.inputTokens, salida: uso.outputTokens };
}
