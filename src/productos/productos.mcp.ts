import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Ctx, Payload } from '@nestjs/microservices';
import { McpContext, McpController, Tool, ToolRoles } from '@rekog/mcp-nest';
import { z } from 'zod';
import { ROL_EQUIPO } from '../mcp/mcp-acceso.guard';
import { DEFINICIONES } from './productos.herramientas';
import { ProductosVectorizacion } from './productos-vectorizacion.service';
import { ProductosService } from './productos.service';

// Las mismas capacidades de la API, ahora como herramientas para un modelo de IA.
// Reutiliza el mismo ProductosService y las mismas definiciones que el asistente.
// Las de lectura son para cualquier usuario autenticado; ajustar_stock, solo para el equipo.
@McpController()
export class ProductosMcp {
  constructor(
    private readonly productos: ProductosService,
    private readonly vectorizacion: ProductosVectorizacion,
  ) {}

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

  @Tool({
    name: 'recomendar_productos',
    description: DEFINICIONES.recomendar_productos.descripcion,
    parameters: DEFINICIONES.recomendar_productos.schema,
    annotations: { readOnlyHint: true },
  })
  async recomendar(
    @Payload()
    { necesidad, ...filtros }: { necesidad: string; talla?: 'S' | 'M' | 'L' | 'XL'; precioMaxClp?: number; soloConStock: boolean },
  ) {
    return json(await this.vectorizacion.buscar(necesidad, filtros));
  }

  // Con @ToolRoles el servidor oculta la herramienta en tools/list a quien no tiene
  // el rol y rechaza la llamada si igual la intenta. Falla cerrado: sin usuario, no hay rol.
  @Tool({
    name: 'ajustar_stock',
    description: DEFINICIONES.ajustar_stock.descripcion,
    // MCP no trae un id de llamada que se mantenga si el cliente reintenta (el id de JSON-RPC
    // cambia): la llave de idempotencia la manda el cliente, si quiere.
    parameters: DEFINICIONES.ajustar_stock.schema.extend({
      claveIdempotencia: z
        .string()
        .trim()
        .min(8)
        .max(100)
        .optional()
        .describe(
          'Opcional. Un id único para este ajuste, por ejemplo un UUID. Si repites la llamada ' +
            'porque no llegó la respuesta, manda la misma clave: el ajuste no se aplica dos veces.',
        ),
    }),
    // destructiveHint le avisa al cliente (Claude) que pida confirmación antes de llamarla.
    // idempotentHint sigue en false: sin clave, repetir la llamada vuelve a ajustar.
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  })
  @ToolRoles([ROL_EQUIPO])
  async ajustarStock(
    @Payload()
    { sku, cantidad, motivo, claveIdempotencia }: { sku: string; cantidad: number; motivo: string; claveIdempotencia?: string },
    @Ctx() ctx: McpContext,
  ) {
    // Quién lo pidió sale del token (el usuario de GitHub), no de lo que escriba el modelo,
    // y queda en el registro de ajustes_stock junto al motivo.
    const usuario = ctx.getUser<{ username?: string }>()?.username ?? 'desconocido';
    // Con el usuario como prefijo, la clave de una persona no choca con la de otra
    // ni con los toolCallId del asistente.
    const referencia = claveIdempotencia ? `mcp:${usuario.toLowerCase()}:${claveIdempotencia}` : undefined;
    try {
      return json(
        await this.productos.ajustarStock(sku, cantidad, `${motivo} (por ${usuario}, vía MCP)`, referencia),
      );
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadRequestException || error instanceof ConflictException) {
        return { content: [{ type: 'text' as const, text: error.message }], isError: true };
      }
      throw error;
    }
  }
}

function json(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}
