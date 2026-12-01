import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { ModelMessage } from 'ai';
import { ConversacionesService } from '../conversaciones/conversaciones.service';
import { DocumentosHerramientas } from '../documentos/documentos.herramientas';
import { ExtraccionFallidaError, LlmService, type RespuestaConHerramientas } from '../llm/llm.service';
import { ProductosHerramientas } from '../productos/productos.herramientas';
import { ProductosService } from '../productos/productos.service';
import { crearSchemaFiltros, type FiltrosBusqueda } from './filtros.schema';
import { INSTRUCCIONES_CHAT, INSTRUCCIONES_EQUIPO } from './instrucciones';

const INSTRUCCIONES_FILTROS = `Convierte el mensaje de un cliente de una tienda chilena de poleras
y polerones en filtros de búsqueda. Completa solo lo que el cliente dijo; no adivines.`;

export interface Aprobacion {
  aprobacionId: string;
  aprobar: boolean;
  motivo?: string;
}

export interface MensajeChat {
  conversacionId?: string; // sin id = conversación nueva
  pregunta?: string;
  aprobacion?: Aprobacion; // en vez de una pregunta: la respuesta a una acción pendiente
  equipo: boolean;
}

// La lógica del asistente, separada del controlador: la usan la API y los evals,
// así lo que se evalúa es exactamente lo que responde en producción.
@Injectable()
export class AsistenteService {
  constructor(
    private readonly llm: LlmService,
    private readonly productos: ProductosService,
    private readonly herramientasProductos: ProductosHerramientas,
    private readonly herramientasDocumentos: DocumentosHerramientas,
    private readonly conversaciones: ConversacionesService,
  ) {}

  // Un turno del asistente sin memoria propia: recibe la conversación y devuelve lo que pasó.
  responder({ mensajes, equipo }: { mensajes: ModelMessage[]; equipo: boolean }): Promise<RespuestaConHerramientas> {
    return this.llm.conversar({
      instrucciones: equipo ? INSTRUCCIONES_EQUIPO : INSTRUCCIONES_CHAT,
      mensajes,
      herramientas: {
        ...this.herramientasProductos.paraAiSdk({ puedeEscribir: equipo }),
        ...this.herramientasDocumentos.paraAiSdk(),
      },
      maxPasos: 5,
      // El modelo puede proponer un ajuste de stock, pero no se ejecuta hasta que
      // una persona del equipo lo aprueba (módulo 8).
      aprobaciones: { ajustar_stock: 'user-approval' },
    });
  }

  // El chat con memoria: lee la conversación, agrega el turno nuevo y guarda todo.
  async chat({ conversacionId, pregunta, aprobacion, equipo }: MensajeChat) {
    // Aprobar es una acción del equipo, aunque se conozca el id de la conversación.
    if (aprobacion && !equipo) throw new ForbiddenException('Solo el equipo puede aprobar acciones');

    const id = conversacionId ?? (await this.conversaciones.crear());
    const historial = conversacionId ? await this.conversaciones.historial(id) : [];

    let nuevos: ModelMessage[];
    if (aprobacion) {
      verificarPendiente(historial, aprobacion.aprobacionId);
      nuevos = [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: aprobacion.aprobacionId,
              approved: aprobacion.aprobar,
              reason: aprobacion.motivo,
            },
          ],
        },
      ];
    } else {
      nuevos = [{ role: 'user', content: pregunta ?? '' }];
    }

    const resultado = await this.responder({ mensajes: [...historial, ...nuevos], equipo });
    // Se guarda el turno y TODO lo que pasó (llamadas, resultados, aprobaciones pendientes),
    // así el próximo mensaje tiene el contexto completo.
    await this.conversaciones.agregar(id, [...nuevos, ...resultado.mensajesNuevos]);

    return {
      conversacionId: id,
      respuesta:
        resultado.estado === 'cortada'
          ? 'No alcancé a terminar la consulta. ¿Puedes hacer una pregunta más específica?'
          : resultado.texto,
      estado: resultado.estado,
      completa: resultado.completa,
      pendientes: resultado.pendientes,
      pasos: resultado.pasos,
      uso: resultado.uso,
    };
  }

  // El modelo entiende el mensaje y devuelve filtros; el código busca con ellos.
  async buscar(pregunta: string) {
    const filtros = await this.extraerFiltros(pregunta);
    if (!filtros) return { entendido: false as const, filtros: null };
    return { entendido: true as const, filtros, productos: await this.productos.filtrar(filtros) };
  }

  // null = el modelo no logró devolver filtros válidos (el que llama decide el plan B).
  async extraerFiltros(pregunta: string): Promise<FiltrosBusqueda | null> {
    const schema = crearSchemaFiltros(await this.productos.opciones());
    try {
      return await this.llm.extraer({ schema, instrucciones: INSTRUCCIONES_FILTROS, texto: pregunta });
    } catch (error) {
      if (error instanceof ExtraccionFallidaError) return null;
      throw error;
    }
  }
}

// Una aprobación solo vale para una solicitud que existe y que nadie respondió todavía.
// Sin esto, repetir el mismo POST ajustaría el stock dos veces.
function verificarPendiente(historial: ModelMessage[], aprobacionId: string) {
  const partes = historial.flatMap((m): { type: string; approvalId?: string }[] =>
    typeof m.content === 'string' ? [] : m.content,
  );
  const solicitada = partes.some((p) => p.type === 'tool-approval-request' && p.approvalId === aprobacionId);
  const respondida = partes.some((p) => p.type === 'tool-approval-response' && p.approvalId === aprobacionId);
  if (!solicitada || respondida) {
    throw new ConflictException('Esa aprobación no existe o ya fue respondida');
  }
}
