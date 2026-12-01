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
  // En vez de una pregunta: la respuesta a TODAS las acciones pendientes de la conversación.
  aprobaciones?: Aprobacion[];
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
  async chat({ conversacionId, pregunta, aprobaciones, equipo }: MensajeChat) {
    // Aprobar es una acción del equipo, aunque se conozca el id de la conversación.
    if (aprobaciones && !equipo) throw new ForbiddenException('Solo el equipo puede aprobar acciones');

    const historial = conversacionId ? await this.conversaciones.historial(conversacionId) : [];
    const abiertas = pendientesAbiertas(historial);

    let nuevos: ModelMessage[];
    if (aprobaciones) {
      verificarAprobaciones(abiertas, aprobaciones);
      nuevos = [
        {
          role: 'tool',
          content: aprobaciones.map((a) => ({
            type: 'tool-approval-response' as const,
            approvalId: a.aprobacionId,
            approved: a.aprobar,
            reason: a.motivo,
          })),
        },
      ];
    } else {
      // El modelo espera la respuesta a sus acciones antes de seguir conversando.
      if (abiertas.length > 0) {
        throw new ConflictException({
          message: 'Hay acciones esperando aprobación: apruébalas o recházalas antes de preguntar otra cosa',
          pendientes: abiertas,
        });
      }
      nuevos = [{ role: 'user', content: pregunta ?? '' }];
    }

    const id = conversacionId ?? (await this.conversaciones.crear());
    const resultado = await this.responder({ mensajes: [...historial, ...nuevos], equipo });
    // Se guarda el turno y TODO lo que pasó (llamadas, resultados, aprobaciones pendientes),
    // así el próximo mensaje tiene el contexto completo.
    await this.conversaciones.agregar(id, [...nuevos, ...resultado.mensajesNuevos]);

    return {
      conversacionId: id,
      respuesta: resultado.estado === 'cortada' ? mensajeCortada(resultado) : resultado.texto,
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

// Solicitudes de aprobación del historial que nadie respondió todavía.
function pendientesAbiertas(historial: ModelMessage[]): string[] {
  const partes = historial.flatMap((m): { type: string; approvalId?: string }[] =>
    typeof m.content === 'string' ? [] : m.content,
  );
  const respondidas = new Set(partes.filter((p) => p.type === 'tool-approval-response').map((p) => p.approvalId));
  return partes
    .filter((p) => p.type === 'tool-approval-request' && !respondidas.has(p.approvalId))
    .map((p) => p.approvalId!);
}

// Cada aprobación tiene que corresponder a una solicitud abierta, y hay que responderlas
// todas juntas: el modelo no puede seguir con una llamada sin resultado. Una aprobación
// que ya se respondió no se acepta de nuevo (y ajustar_stock además es idempotente).
function verificarAprobaciones(abiertas: string[], aprobaciones: Aprobacion[]) {
  const ids = aprobaciones.map((a) => a.aprobacionId);
  const desconocidas = ids.filter((id) => !abiertas.includes(id));
  if (desconocidas.length > 0 || new Set(ids).size !== ids.length) {
    throw new ConflictException('Alguna aprobación no existe, ya fue respondida o viene repetida');
  }
  const faltantes = abiertas.filter((id) => !ids.includes(id));
  if (faltantes.length > 0) {
    throw new ConflictException({ message: 'Faltan acciones por responder: hay que responderlas todas juntas', pendientes: faltantes });
  }
}

// Si se cortó después de cambiar datos, hay que decirlo: si no, la persona repite el pedido.
function mensajeCortada(resultado: RespuestaConHerramientas): string {
  const escrituras = resultado.pasos.filter((p) => p.ok && HERRAMIENTAS_QUE_ESCRIBEN.has(p.herramienta));
  const base = 'No alcancé a terminar la consulta. ¿Puedes hacer una pregunta más específica?';
  if (escrituras.length === 0) return base;
  const detalle = escrituras.map((p) => JSON.stringify(p.entrada)).join(', ');
  return `${base} Ojo: alcancé a ejecutar ${escrituras.map((p) => p.herramienta).join(', ')} (${detalle}); revisa antes de repetir.`;
}

const HERRAMIENTAS_QUE_ESCRIBEN = new Set(['ajustar_stock']);
