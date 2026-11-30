import { NotFoundException } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import { McpController, Tool } from '@rekog/mcp-nest';
import { DEFINICIONES } from './productos.herramientas';
import { ProductosService } from './productos.service';

// Las mismas capacidades de la API, ahora como herramientas para un modelo de IA.
// Reutiliza el mismo ProductosService y las mismas definiciones que el asistente.
// Por ahora solo lectura: ajustar_stock llega a MCP cuando tenga auth (módulo 7).
@McpController()
export class ProductosMcp {
  constructor(private readonly productos: ProductosService) {}

  @Tool({
    name: 'buscar_productos',
    description: DEFINICIONES.buscar_productos.descripcion,
    parameters: DEFINICIONES.buscar_productos.schema,
    annotations: { readOnlyHint: true },
  })
  async buscarProductos(@Payload() { texto }: { texto?: string }) {
    return json(await this.productos.buscar(texto));
  }

  @Tool({
    name: 'consultar_stock',
    description: DEFINICIONES.consultar_stock.descripcion,
    parameters: DEFINICIONES.consultar_stock.schema,
    annotations: { readOnlyHint: true },
  })
  async consultarStock(@Payload() { sku }: { sku: string }) {
    try {
      return json(await this.productos.porSku(sku));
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
    description: DEFINICIONES.productos_stock_bajo.descripcion,
    parameters: DEFINICIONES.productos_stock_bajo.schema,
    annotations: { readOnlyHint: true },
  })
  async stockBajo(@Payload() { umbral }: { umbral: number }) {
    return json(await this.productos.stockBajo(umbral));
  }
}

function json(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}
