import { NotFoundException } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import { McpController, Tool } from '@rekog/mcp-nest';
import { z } from 'zod';
import { ProductosService } from './productos.service';

// Las mismas capacidades de la API, ahora como herramientas para un modelo de IA.
// Reutiliza el mismo ProductosService: cero lógica duplicada.
@McpController()
export class ProductosMcp {
  constructor(private readonly productos: ProductosService) {}

  @Tool({
    name: 'buscar_productos',
    description:
      'Busca productos de la tienda por nombre, color, talla, categoría o SKU. ' +
      'Sin texto devuelve el catálogo completo. Precios en pesos chilenos (CLP).',
    parameters: z.object({
      texto: z
        .string()
        .optional()
        .describe('Texto a buscar, por ejemplo "polerón gris" o "negro"'),
    }),
    annotations: { readOnlyHint: true },
  })
  buscarProductos(@Payload() { texto }: { texto?: string }) {
    return json(this.productos.buscar(texto));
  }

  @Tool({
    name: 'consultar_stock',
    description: 'Devuelve el stock y precio de un producto por su SKU exacto.',
    parameters: z.object({
      sku: z.string().describe('SKU del producto, por ejemplo "POL-NEG-M"'),
    }),
    annotations: { readOnlyHint: true },
  })
  consultarStock(@Payload() { sku }: { sku: string }) {
    try {
      return json(this.productos.porSku(sku));
    } catch (error) {
      if (error instanceof NotFoundException) {
        // isError le dice al modelo que la llamada falló, para que pueda corregir el SKU.
        return { content: [{ type: 'text', text: error.message }], isError: true };
      }
      throw error;
    }
  }

  @Tool({
    name: 'productos_stock_bajo',
    description:
      'Lista los productos con stock igual o menor al umbral, del más escaso al menos escaso.',
    parameters: z.object({
      umbral: z.number().int().min(0).default(5).describe('Unidades máximas'),
    }),
    annotations: { readOnlyHint: true },
  })
  stockBajo(@Payload() { umbral }: { umbral: number }) {
    return json(this.productos.stockBajo(umbral));
  }
}

function json(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}
