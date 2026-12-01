import { Injectable } from '@nestjs/common';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { ProductosVectorizacion } from './productos-vectorizacion.service';
import { ProductosService } from './productos.service';

// Las herramientas se definen UNA vez: nombre, descripción y schema.
// Las usan el asistente (AI SDK) y el servidor MCP, así nunca se desincronizan.
export const DEFINICIONES = {
  buscar_productos: {
    descripcion:
      'Busca productos de la tienda por nombre, color, talla, categoría o SKU. ' +
      'Sin texto devuelve el catálogo completo. Precios en pesos chilenos (CLP).',
    schema: z.object({
      texto: z
        .string()
        .optional()
        .describe('Texto a buscar, por ejemplo "polerón gris" o "negro"'),
    }),
  },
  consultar_stock: {
    descripcion: 'Devuelve el stock y precio de un producto por su SKU exacto.',
    schema: z.object({
      sku: z.string().describe('SKU del producto, por ejemplo "POL-NEG-M"'),
    }),
  },
  productos_stock_bajo: {
    descripcion:
      'Lista los productos con stock igual o menor al umbral, del más escaso al menos escaso.',
    schema: z.object({
      umbral: z.number().int().min(0).default(5).describe('Unidades máximas'),
    }),
  },
  recomendar_productos: {
    descripcion:
      'Recomienda productos por lo que la persona busca o necesita, aunque no use las palabras ' +
      'del catálogo (por ejemplo "algo abrigado para el sur", "para correr", "un regalo para ' +
      'alguien que ama la montaña"). Devuelve líneas de producto con sus tallas y colores.',
    schema: z.object({
      necesidad: z.string().min(3).describe('Lo que busca la persona, en sus palabras'),
      talla: z.enum(['S', 'M', 'L', 'XL']).optional().describe('Solo si la persona la dijo'),
      precioMaxClp: z.number().int().positive().optional().describe('Presupuesto máximo en CLP'),
      soloConStock: z.boolean().default(true),
    }),
  },
  ajustar_stock: {
    descripcion:
      'Suma o resta unidades al stock de un producto (por ejemplo, tras recibir mercadería ' +
      'o encontrar una diferencia en bodega). Solo para el equipo de la tienda.',
    schema: z.object({
      sku: z.string().describe('SKU exacto del producto'),
      cantidad: z
        .number()
        .int()
        .min(-10_000)
        .max(10_000)
        .refine((n) => n !== 0, 'La cantidad no puede ser 0')
        .describe('Unidades a sumar (positivo) o restar (negativo)'),
      motivo: z.string().trim().min(3).max(200).describe('Por qué se ajusta, para el registro'),
    }),
  },
} as const;

@Injectable()
export class ProductosHerramientas {
  constructor(
    private readonly productos: ProductosService,
    private readonly vectorizacion: ProductosVectorizacion,
  ) {}

  // Arma las herramientas para el AI SDK según lo que puede hacer quien pregunta.
  // Lo que no se incluye aquí, el modelo ni siquiera sabe que existe.
  paraAiSdk({ puedeEscribir }: { puedeEscribir: boolean }): ToolSet {
    const lectura = {
      buscar_productos: tool({
        description: DEFINICIONES.buscar_productos.descripcion,
        inputSchema: DEFINICIONES.buscar_productos.schema,
        execute: async ({ texto }) => this.productos.buscar(texto),
      }),
      consultar_stock: tool({
        description: DEFINICIONES.consultar_stock.descripcion,
        inputSchema: DEFINICIONES.consultar_stock.schema,
        // Si el SKU no existe, el service lanza un error y el AI SDK se lo devuelve
        // al modelo como resultado fallido: el modelo puede corregir y reintentar.
        execute: async ({ sku }) => this.productos.porSku(sku),
      }),
      productos_stock_bajo: tool({
        description: DEFINICIONES.productos_stock_bajo.descripcion,
        inputSchema: DEFINICIONES.productos_stock_bajo.schema,
        execute: async ({ umbral }) => this.productos.stockBajo(umbral),
      }),
      recomendar_productos: tool({
        description: DEFINICIONES.recomendar_productos.descripcion,
        inputSchema: DEFINICIONES.recomendar_productos.schema,
        execute: async ({ necesidad, ...filtros }) => this.vectorizacion.buscar(necesidad, filtros),
      }),
    };
    if (!puedeEscribir) return lectura;

    return {
      ...lectura,
      ajustar_stock: tool({
        description: DEFINICIONES.ajustar_stock.descripcion,
        inputSchema: DEFINICIONES.ajustar_stock.schema,
        // El id de la llamada es la llave de idempotencia: si la misma llamada se ejecuta
        // dos veces (una aprobación repetida, un reintento), el stock se ajusta una sola vez.
        execute: async ({ sku, cantidad, motivo }, { toolCallId }) =>
          this.productos.ajustarStock(sku, cantidad, motivo, toolCallId),
      }),
    };
  }
}
