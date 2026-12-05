import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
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
import { UsoService } from './uso.service';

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
  // Una pregunta suelta, o la conversación completa (memoria) terminando en la pregunta.
  pregunta?: string;
  mensajes?: ModelMessage[];
  herramientas: ToolSet;
  maxPasos?: number; // límite de vueltas modelo → herramienta → modelo
  timeoutMs?: number; // tiempo máximo de toda la conversación
  abortSignal?: AbortSignal;
  alTerminarPaso?: (pasos: PasoHerramienta[]) => void | Promise<void>; // para reportar progreso
}

export interface PasoHerramienta {
  herramienta: string;
  entrada: unknown;
  ok: boolean;
}

export interface RespuestaConHerramientas extends Respuesta {
  completa: boolean; // false si se cortó por el límite de pasos o el texto quedó truncado
  pasos: PasoHerramienta[];
  mensajesNuevos: ModelMessage[]; // lo que hay que guardar en la memoria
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

  // UsoService es opcional para poder probar LlmService solo, sin base de datos.
  constructor(
    @Inject(LLM_MODEL) private readonly modelo: LanguageModel,
    @Optional() private readonly uso?: UsoService,
  ) {}

  async generar({ instrucciones, pregunta }: Consulta): Promise<Respuesta> {
    await this.uso?.verificar();
    const resultado = await generateText({
      model: this.modelo,
      instructions: instrucciones,
      prompt: pregunta,
      maxRetries: 2,
      timeout: 30_000,
    });
    await this.uso?.registrar(resultado.usage);
    return { texto: resultado.text, uso: resumirUso(resultado.usage) };
  }

  // Devuelve el resultado en streaming: el controlador decide cómo enviarlo.
  // abortSignal corta la llamada al proveedor si el cliente se desconecta (y deja de costar).
  async transmitir({ instrucciones, pregunta }: Consulta, abortSignal?: AbortSignal) {
    await this.uso?.verificar();
    return streamText({
      model: this.modelo,
      instructions: instrucciones,
      prompt: pregunta,
      maxRetries: 2,
      timeout: 60_000,
      abortSignal,
      onEnd: async ({ usage }) => {
        await this.uso?.registrar(usage);
      },
    });
  }

  // El modelo puede llamar herramientas, leer sus resultados y seguir, hasta responder
  // o hasta llegar a maxPasos (para que una conversación no se coma el presupuesto).
  async conversar({
    instrucciones,
    pregunta,
    mensajes,
    herramientas,
    maxPasos = 5,
    timeoutMs = 60_000,
    abortSignal,
    alTerminarPaso,
  }: Conversacion): Promise<RespuestaConHerramientas> {
    await this.uso?.verificar();
    const pasos: PasoHerramienta[] = [];
    const resultado = await generateText({
      model: this.modelo,
      instructions: instrucciones,
      messages: mensajes ?? [{ role: 'user', content: pregunta ?? '' }],
      tools: herramientas,
      stopWhen: isStepCount(maxPasos),
      maxRetries: 2,
      timeout: timeoutMs,
      abortSignal,
      onStepEnd: async ({ content }) => {
        for (const parte of content) {
          if (parte.type === 'tool-result' || parte.type === 'tool-error') {
            pasos.push({ herramienta: parte.toolName, entrada: parte.input, ok: parte.type === 'tool-result' });
            this.logger.log(`tool ${parte.toolName} ${parte.type === 'tool-result' ? 'ok' : 'falló'}`);
          }
        }
        await alTerminarPaso?.([...pasos]);
      },
    });
    await this.uso?.registrar(resultado.usage);

    return {
      texto: resultado.text,
      // Si el último paso todavía pedía herramientas, se cortó por el límite de pasos;
      // 'length' o 'content-filter' = el texto quedó truncado o bloqueado.
      completa: !['tool-calls', 'length', 'content-filter'].includes(resultado.finishReason),
      pasos,
      // Cada paso trae sus propios mensajes (llamadas, resultados, texto): todos van a la memoria.
      mensajesNuevos: resultado.steps.flatMap((paso) => paso.response.messages),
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
      await this.uso?.verificar();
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
        await this.uso?.registrar(resultado.usage);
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
