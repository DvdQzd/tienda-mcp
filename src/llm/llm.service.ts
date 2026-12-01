import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  generateText,
  NoObjectGeneratedError,
  Output,
  stepCountIs,
  streamText,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolApprovalStatus,
  type ToolSet,
} from 'ai';
import type { z } from 'zod';
import { contexto, type Contexto } from '../observabilidad/contexto';
import { vistaPrevia } from '../observabilidad/redactar';
import { TrazasService, type NuevaTraza } from '../observabilidad/trazas.service';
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
  // Qué herramientas necesitan un humano antes de ejecutarse (módulo 8), por ejemplo
  // { ajustar_stock: 'user-approval' }. 'denied' la bloquea y el modelo recibe el motivo.
  aprobaciones?: Record<string, ToolApprovalStatus>;
}

export interface AprobacionPendiente {
  aprobacionId: string;
  herramienta: string;
  entrada: unknown;
}

export type EstadoConversacion = 'completa' | 'cortada' | 'esperando_aprobacion';

export interface PasoHerramienta {
  herramienta: string;
  entrada: unknown;
  ok: boolean;
}

export interface RespuestaConHerramientas extends Respuesta {
  estado: EstadoConversacion;
  completa: boolean; // false si se cortó por el límite de pasos o espera una aprobación
  pasos: PasoHerramienta[];
  pendientes: AprobacionPendiente[]; // herramientas que esperan el sí de una persona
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

  // UsoService y TrazasService son opcionales para poder probar LlmService solo, sin base de datos.
  constructor(
    @Inject(LLM_MODEL) private readonly modelo: LanguageModel,
    @Optional() private readonly uso?: UsoService,
    @Optional() private readonly trazas?: TrazasService,
  ) {}

  async generar({ instrucciones, pregunta }: Consulta): Promise<Respuesta> {
    await this.uso?.verificar();
    const traza = this.iniciarTraza('generar', pregunta);
    try {
      const resultado = await generateText({
        model: this.modelo,
        instructions: instrucciones,
        prompt: pregunta,
        maxRetries: 2,
        timeout: 30_000,
      });
      await this.uso?.registrar(resultado.usage);
      await traza.terminar({ resultado: 'ok', uso: resultado.usage });
      return { texto: resultado.text, uso: resumirUso(resultado.usage) };
    } catch (error) {
      await traza.fallar(error);
      throw error;
    }
  }

  // Devuelve el resultado en streaming: el controlador decide cómo enviarlo.
  // abortSignal corta la llamada al proveedor si el cliente se desconecta (y deja de costar).
  async transmitir({ instrucciones, pregunta }: Consulta, abortSignal?: AbortSignal) {
    await this.uso?.verificar();
    const traza = this.iniciarTraza('transmitir', pregunta);
    return streamText({
      model: this.modelo,
      instructions: instrucciones,
      prompt: pregunta,
      maxRetries: 2,
      timeout: 60_000,
      abortSignal,
      onEnd: async ({ totalUsage }) => {
        await this.uso?.registrar(totalUsage);
        await traza.terminar({ resultado: 'ok', uso: totalUsage });
      },
      onError: async ({ error }) => {
        await traza.fallar(error);
      },
      // El cliente cerró la conexión (o se cumplió el timeout): igual queda la traza.
      onAbort: async () => {
        await traza.terminar({ resultado: 'cortada' });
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
    aprobaciones,
  }: Conversacion): Promise<RespuestaConHerramientas> {
    await this.uso?.verificar();
    const conversacion = mensajes ?? [{ role: 'user', content: pregunta ?? '' }];
    const traza = this.iniciarTraza('conversar', ultimoTextoDelUsuario(conversacion));
    const pasos: PasoHerramienta[] = [];
    const contadas = new Set<string>(); // toolCallIds ya reportados en pasos
    try {
      const resultado = await generateText({
        model: this.modelo,
        instructions: instrucciones,
        messages: conversacion,
        tools: herramientas,
        toolApproval: aprobaciones,
        stopWhen: stepCountIs(maxPasos),
        maxRetries: 2,
        timeout: timeoutMs,
        abortSignal,
        onStepEnd: async ({ content }) => {
          for (const parte of content) {
            if (parte.type === 'tool-result' || parte.type === 'tool-error') {
              contadas.add(parte.toolCallId);
              pasos.push({ herramienta: parte.toolName, entrada: parte.input, ok: parte.type === 'tool-result' });
              this.logger.log(`tool ${parte.toolName} ${parte.type === 'tool-result' ? 'ok' : 'falló'}`);
            }
          }
          await alTerminarPaso?.([...pasos]);
        },
      });
      await this.uso?.registrar(resultado.totalUsage);
      // Una herramienta aprobada se ejecuta ANTES del primer paso: su resultado no pasa por
      // onStepEnd, pero sí viene en responseMessages. La sumamos al principio de los pasos.
      pasos.unshift(...pasosAprobados(conversacion, resultado.responseMessages, contadas));

      // Herramientas que el modelo quiso usar y que esperan el sí de una persona.
      const pendientes: AprobacionPendiente[] = resultado.content.flatMap((parte) =>
        parte.type === 'tool-approval-request' && !parte.isAutomatic
          ? [{ aprobacionId: parte.approvalId, herramienta: parte.toolCall.toolName, entrada: parte.toolCall.input }]
          : [],
      );
      const estado: EstadoConversacion =
        pendientes.length > 0
          ? 'esperando_aprobacion'
          : // Si el último paso todavía pedía herramientas, se cortó por el límite de pasos;
            // 'length' o 'content-filter' = el texto quedó truncado o bloqueado.
            ['tool-calls', 'length', 'content-filter'].includes(resultado.finishReason)
            ? 'cortada'
            : 'completa';

      await traza.terminar({
        resultado: estado === 'completa' ? 'ok' : estado,
        uso: resultado.totalUsage,
        pasos: resultado.steps.length,
        herramientas: pasos.map((p) => p.herramienta),
      });

      return {
        texto: resultado.text,
        estado,
        completa: estado === 'completa',
        pasos,
        pendientes,
        // Todo lo que generó esta llamada (resultados de herramientas aprobadas, llamadas,
        // resultados y texto de cada paso): va completo a la memoria.
        mensajesNuevos: resultado.responseMessages,
        uso: resumirUso(resultado.totalUsage),
      };
    } catch (error) {
      await traza.fallar(error, { herramientas: pasos.map((p) => p.herramienta) });
      throw error;
    }
  }

  // Convierte texto libre en un objeto que cumple el schema, o falla con ExtraccionFallidaError.
  async extraer<S extends z.ZodType>({
    schema,
    instrucciones,
    texto,
    reintentos = 1,
  }: Extraccion<S>): Promise<z.infer<S>> {
    const mensajes: ModelMessage[] = [{ role: 'user', content: texto }];
    // Una traza por extracción, sumando los intentos: lo que importa es cuánto costó entender el texto.
    const traza = this.iniciarTraza('extraer', texto);
    const total = { inputTokens: 0, outputTokens: 0 };
    const sumar = (uso?: LanguageModelUsage) => {
      total.inputTokens += uso?.inputTokens ?? 0;
      total.outputTokens += uso?.outputTokens ?? 0;
    };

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
        sumar(resultado.usage);
        await traza.terminar({ resultado: 'ok', uso: total, pasos: intento + 1 });
        return resultado.output as z.infer<S>;
      } catch (error) {
        // Errores de red o de API key no se corrigen pidiéndole otra cosa al modelo.
        if (!NoObjectGeneratedError.isInstance(error)) {
          await traza.fallar(error, { uso: total, pasos: intento + 1 });
          throw error;
        }
        sumar(error.usage);
        if (error.usage) await this.uso?.registrar(error.usage);

        const causa = error.cause instanceof Error ? error.cause.message : error.message;
        const motivo = causa.slice(0, 500); // acotado: va al log y de vuelta al modelo
        this.logger.warn(`Salida inválida (intento ${intento + 1}): ${motivo}`);
        if (intento >= reintentos) {
          await traza.terminar({ resultado: 'formato_invalido', error: motivo, uso: total, pasos: intento + 1 });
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

  // Arranca el cronómetro y captura el contexto (request, origen) en el momento de la llamada.
  private iniciarTraza(operacion: NuevaTraza['operacion'], texto?: string) {
    const inicio = performance.now();
    const ctx: Contexto | undefined = contexto.actual();
    const base = { contexto: ctx, operacion, modelo: nombreModelo(this.modelo), vistaPrevia: vistaPrevia(texto) };
    let registrada = false; // en streaming, onEnd y onError no deben registrar dos veces

    const guardar = async (datos: Omit<NuevaTraza, keyof typeof base | 'duracionMs'>) => {
      if (registrada || !this.trazas) return;
      registrada = true;
      await this.trazas.registrar({ ...base, ...datos, duracionMs: performance.now() - inicio });
    };
    type Extra = { uso?: Partial<Pick<LanguageModelUsage, 'inputTokens' | 'outputTokens'>>; pasos?: number; herramientas?: string[] };
    const tokens = (uso?: Extra['uso']) => ({ tokensEntrada: uso?.inputTokens, tokensSalida: uso?.outputTokens });

    return {
      terminar: ({ uso, ...resto }: Extra & { resultado: NuevaTraza['resultado']; error?: string }) =>
        guardar({ ...resto, ...tokens(uso) }),
      fallar: (error: unknown, { uso, ...resto }: Extra = {}) =>
        guardar({ ...resto, ...tokens(uso), resultado: 'error', error: error instanceof Error ? error.message : String(error) }),
    };
  }
}

function resumirUso(uso: LanguageModelUsage) {
  return { entrada: uso.inputTokens, salida: uso.outputTokens };
}

export function nombreModelo(modelo: LanguageModel): string {
  return typeof modelo === 'string' ? modelo : `${modelo.provider}/${modelo.modelId}`;
}

// Resultados de herramientas que se ejecutaron por una aprobación (están en responseMessages
// pero no pasaron por onStepEnd). La entrada se busca en la llamada original del historial.
function pasosAprobados(historial: ModelMessage[], respuesta: ModelMessage[], contadas: Set<string>): PasoHerramienta[] {
  const entradas = new Map<string, unknown>();
  for (const m of historial) {
    if (m.role !== 'assistant' || typeof m.content === 'string') continue;
    for (const parte of m.content) if (parte.type === 'tool-call') entradas.set(parte.toolCallId, parte.input);
  }
  return respuesta.flatMap((m) =>
    m.role !== 'tool'
      ? []
      : m.content.flatMap((parte) =>
          parte.type === 'tool-result' && !contadas.has(parte.toolCallId)
            ? [
                {
                  herramienta: parte.toolName,
                  entrada: entradas.get(parte.toolCallId),
                  // execution-denied = la persona la rechazó; error-* = la herramienta falló
                  ok: !['execution-denied', 'error-text', 'error-json'].includes(parte.output.type),
                },
              ]
            : [],
        ),
  );
}

// Para la vista previa de la traza: lo último que escribió la persona.
function ultimoTextoDelUsuario(mensajes: ModelMessage[]): string | undefined {
  const ultimo = [...mensajes].reverse().find((m) => m.role === 'user');
  if (!ultimo) return undefined;
  return typeof ultimo.content === 'string'
    ? ultimo.content
    : ultimo.content.map((parte) => (parte.type === 'text' ? parte.text : '')).join(' ');
}
