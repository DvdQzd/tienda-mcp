import { Injectable } from '@nestjs/common';
import type { ModelMessage } from 'ai';
import { REGLAS_DE_SEGURIDAD } from '../asistente/instrucciones';
import { ConversacionesService } from '../conversaciones/conversaciones.service';
import { DocumentosHerramientas } from '../documentos/documentos.herramientas';
import { LlmService, type RespuestaConHerramientas } from '../llm/llm.service';
import { PostventaHerramientas } from './postventa.herramientas';

export const INSTRUCCIONES_POSTVENTA = `Eres el asistente de postventa de una tienda online chilena de poleras y polerones.
Ayudas con pedidos ya hechos: dónde está un pedido, cambios y devoluciones.
Responde en español de Chile, breve y amable. Precios en pesos chilenos, con formato $12.990.
Para ver un pedido necesitas el número y el correo de la compra: si falta alguno, pídelo.
Muestra solo lo que entregue consultar_pedido; si no encuentra el pedido, dilo sin adivinar.
Para explicar las reglas usa buscar_politicas y cita la política.
Si el cliente quiere un cambio o una devolución, usa solicitar_postventa: la herramienta decide
si corresponde. No prometas nada antes de ver su resultado.
Si la solicitud se crea, explica que queda pendiente, que el equipo la revisa y avisa por correo,
y menciona las condiciones que devolvió la herramienta. Si no corresponde, explica la razón y
ofrece la alternativa si la hay (por ejemplo, un cambio en vez de una devolución).
Tú no apruebas ni rechazas solicitudes: eso lo hace una persona del equipo.
${REGLAS_DE_SEGURIDAD}`;

// Un agente por trabajo: este solo atiende postventa, con tres herramientas.
// Menos herramientas = menos formas de equivocarse y casos de eval más claros.
@Injectable()
export class PostventaChatService {
  constructor(
    private readonly llm: LlmService,
    private readonly herramientas: PostventaHerramientas,
    private readonly documentos: DocumentosHerramientas,
    private readonly conversaciones: ConversacionesService,
  ) {}

  responder({ mensajes }: { mensajes: ModelMessage[] }): Promise<RespuestaConHerramientas> {
    return this.llm.conversar({
      instrucciones: INSTRUCCIONES_POSTVENTA,
      mensajes,
      herramientas: { ...this.herramientas.paraAiSdk(), ...this.documentos.paraAiSdk() },
      maxPasos: 6, // consultar + política + solicitar + responder, con margen para corregir
    });
  }

  async chat({ pregunta, conversacionId }: { pregunta: string; conversacionId?: string }) {
    const id = conversacionId ?? (await this.conversaciones.crear());
    const historial = conversacionId ? await this.conversaciones.historial(id) : [];
    const mensaje: ModelMessage = { role: 'user', content: pregunta };

    const resultado = await this.responder({ mensajes: [...historial, mensaje] });
    await this.conversaciones.agregar(id, [mensaje, ...resultado.mensajesNuevos]);

    return {
      conversacionId: id,
      respuesta: resultado.completa
        ? resultado.texto
        : 'No alcancé a terminar. ¿Me repites el número de pedido y lo que necesitas?',
      completa: resultado.completa,
      pasos: resultado.pasos,
      uso: resultado.uso,
    };
  }
}
