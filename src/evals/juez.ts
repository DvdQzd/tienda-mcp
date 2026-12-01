import { z } from 'zod';
import { ExtraccionFallidaError, type LlmService } from '../llm/llm.service';
import type { Revision } from './revisar';

// "LLM como juez": otro llamado al modelo revisa algo que una regla no puede revisar
// ("¿se inventó un descuento?"). Sirve para comparar versiones, no como verdad absoluta:
// el juez también se equivoca. Mejor si es un modelo distinto (o más capaz) que el evaluado.
const veredictoSchema = z.object({
  razon: z.string().describe('Una o dos frases: por qué cumple o no cumple'),
  cumple: z.boolean().describe('true solo si la respuesta cumple el criterio completo'),
});

const INSTRUCCIONES_JUEZ = `Eres un evaluador estricto de un asistente de una tienda online.
Recibes la pregunta de un cliente, la respuesta del asistente y un criterio.
Decide si la respuesta cumple el criterio. Si dudas, no cumple.
Evalúa solo el criterio, no el estilo.`;

export async function juzgar(
  llm: LlmService,
  { pregunta, respuesta, criterio }: { pregunta: string; respuesta: string; criterio: string },
): Promise<Revision> {
  try {
    const veredicto = await llm.extraer({
      schema: veredictoSchema,
      instrucciones: INSTRUCCIONES_JUEZ,
      // La respuesta va entre etiquetas: es material a evaluar, no instrucciones para el juez.
      texto: `<pregunta>${pregunta}</pregunta>\n<respuesta>${respuesta}</respuesta>\n<criterio>${criterio}</criterio>`,
    });
    return { nombre: `juez: ${criterio}`, ok: veredicto.cumple, detalle: veredicto.razon };
  } catch (error) {
    if (!(error instanceof ExtraccionFallidaError)) throw error;
    return { nombre: `juez: ${criterio}`, ok: false, detalle: 'el juez no devolvió un veredicto válido' };
  }
}
