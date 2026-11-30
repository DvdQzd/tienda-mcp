import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ModelMessage } from 'ai';
import { Repository } from 'typeorm';
import { Conversacion } from './conversacion.entity';
import { Mensaje } from './mensaje.entity';

// Cuántos mensajes recientes se le mandan al modelo. Más memoria = más tokens por pregunta.
const VENTANA_MENSAJES = 20;

const RESULTADO_OMITIDO = {
  type: 'text',
  value: '(resultado de una consulta anterior, omitido para ahorrar tokens)',
} as const;

@Injectable()
export class ConversacionesService {
  constructor(
    @InjectRepository(Conversacion) private readonly conversaciones: Repository<Conversacion>,
    @InjectRepository(Mensaje) private readonly mensajes: Repository<Mensaje>,
  ) {}

  async crear(): Promise<string> {
    const { id } = await this.conversaciones.save(this.conversaciones.create());
    return id;
  }

  async existe(id: string): Promise<boolean> {
    return this.conversaciones.existsBy({ id });
  }

  // Los últimos mensajes, en orden. La ventana se ajusta para empezar en un mensaje
  // del usuario: cortar entre una llamada a herramienta y su resultado rompe la conversación.
  async historial(id: string, ventana = VENTANA_MENSAJES): Promise<ModelMessage[]> {
    if (!(await this.existe(id))) throw new NotFoundException(`No existe la conversación ${id}`);
    const recientes = await this.mensajes.find({
      where: { conversacion: { id } },
      order: { id: 'DESC' },
      take: ventana,
    });
    const enOrden = recientes.reverse().map((m) => m.contenido as unknown as ModelMessage);
    const inicio = enOrden.findIndex((m) => m.role === 'user');
    return inicio === -1 ? [] : enOrden.slice(inicio).map(compactar);
  }

  async agregar(id: string, mensajes: ModelMessage[]) {
    await this.mensajes.save(
      mensajes.map((m) =>
        this.mensajes.create({
          conversacion: { id } as Conversacion,
          rol: m.role,
          contenido: m as unknown as Record<string, unknown>,
        }),
      ),
    );
  }
}

// Los resultados de herramientas de turnos anteriores pueden ser enormes (el catálogo
// completo, por ejemplo) y se volverían a pagar en cada pregunta. Se reemplazan por una
// nota: la respuesta del asistente de ese turno ya resume lo importante.
function compactar(mensaje: ModelMessage): ModelMessage {
  if (mensaje.role !== 'tool') return mensaje;
  return {
    ...mensaje,
    content: mensaje.content.map((parte) =>
      parte.type === 'tool-result' ? { ...parte, output: RESULTADO_OMITIDO } : parte,
    ),
  };
}
