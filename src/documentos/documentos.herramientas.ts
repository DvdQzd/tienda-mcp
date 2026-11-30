import { Injectable } from '@nestjs/common';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { DocumentosService } from './documentos.service';

export const DEFINICION_BUSCAR_POLITICAS = {
  descripcion:
    'Busca en las políticas de la tienda: despacho (plazos y costos), cambios y devoluciones, ' +
    'cuidado de las prendas, guía de tallas y medios de pago. Úsala para cualquier pregunta ' +
    'sobre cómo funciona la tienda. Devuelve fragmentos con el título del documento para citarlo.',
  schema: z.object({
    pregunta: z
      .string()
      .min(3)
      .describe('La pregunta del cliente, reformulada si hace falta, por ejemplo "plazo para cambiar talla"'),
  }),
};

@Injectable()
export class DocumentosHerramientas {
  constructor(private readonly documentos: DocumentosService) {}

  paraAiSdk(): ToolSet {
    return {
      buscar_politicas: tool({
        description: DEFINICION_BUSCAR_POLITICAS.descripcion,
        inputSchema: DEFINICION_BUSCAR_POLITICAS.schema,
        execute: async ({ pregunta }) => {
          const resultados = await this.documentos.buscar(pregunta);
          // Un resultado vacío también es información: el modelo debe decir que no sabe.
          if (resultados.length === 0) return { encontrado: false, fragmentos: [] };
          return {
            encontrado: true,
            fragmentos: resultados.map(({ titulo, texto }) => ({ fuente: titulo, texto })),
          };
        },
      }),
    };
  }
}
