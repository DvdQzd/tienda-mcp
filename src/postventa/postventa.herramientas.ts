import { Injectable } from '@nestjs/common';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { PEDIDO_NO_ENCONTRADO, PostventaService } from './postventa.service';

const identificacion = {
  numero: z.string().min(3).max(20).describe('Número de pedido, por ejemplo "TM-1001"'),
  email: z.email().describe('Correo con el que se hizo la compra, tal como lo escribió el cliente'),
};

export const DEFINICIONES_POSTVENTA = {
  consultar_pedido: {
    descripcion:
      'Muestra el estado y los productos de un pedido. Necesita el número de pedido y el correo ' +
      'de la compra; si no coinciden, no devuelve datos.',
    schema: z.object(identificacion),
  },
  solicitar_postventa: {
    descripcion:
      'Pide un cambio o una devolución para productos de un pedido. Revisa la política (plazos, ' +
      'ofertas, fallas) y, si corresponde, deja la solicitud pendiente para que el equipo la apruebe. ' +
      'Si no corresponde, devuelve la razón.',
    schema: z.object({
      ...identificacion,
      tipo: z.enum(['cambio', 'devolucion']).describe('cambio = otra talla o color; devolucion = devolver el dinero'),
      skus: z.array(z.string()).min(1).describe('SKUs de los productos del pedido, como aparecen en consultar_pedido'),
      motivo: z.string().min(3).max(500).describe('Por qué lo pide, en palabras del cliente (y la talla o color nuevo si es cambio)'),
      falla: z
        .boolean()
        .default(false)
        .describe('true solo si el cliente describe una falla de fabricación: costura abierta, mancha de origen o defecto de la tela'),
    }),
  },
} as const;

@Injectable()
export class PostventaHerramientas {
  constructor(private readonly postventa: PostventaService) {}

  // Solo herramientas de cliente: aprobar o rechazar no existe en este agente.
  paraAiSdk(): ToolSet {
    return {
      consultar_pedido: tool({
        description: DEFINICIONES_POSTVENTA.consultar_pedido.descripcion,
        inputSchema: DEFINICIONES_POSTVENTA.consultar_pedido.schema,
        execute: async ({ numero, email }) => {
          const pedido = await this.postventa.buscarPedido(numero, email);
          // No es un error de la herramienta: es una respuesta válida que el modelo debe comunicar.
          return pedido ? { encontrado: true, pedido: this.postventa.resumen(pedido) } : { encontrado: false, mensaje: PEDIDO_NO_ENCONTRADO };
        },
      }),
      solicitar_postventa: tool({
        description: DEFINICIONES_POSTVENTA.solicitar_postventa.descripcion,
        inputSchema: DEFINICIONES_POSTVENTA.solicitar_postventa.schema,
        execute: async (datos) => this.postventa.solicitar(datos),
      }),
    };
  }
}
