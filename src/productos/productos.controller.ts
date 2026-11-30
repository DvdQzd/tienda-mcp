import { Controller, Get, Param, Query } from '@nestjs/common';
import { ProductosService } from './productos.service';

// La API REST de siempre. No la tocamos para agregar MCP.
@Controller('productos')
export class ProductosController {
  constructor(private readonly productos: ProductosService) {}

  @Get()
  buscar(@Query('q') q?: string) {
    return this.productos.buscar(q);
  }

  @Get('stock-bajo')
  stockBajo(@Query('umbral') umbral?: string) {
    return this.productos.stockBajo(umbral ? Number(umbral) : undefined);
  }

  @Get(':sku')
  porSku(@Param('sku') sku: string) {
    return this.productos.porSku(sku);
  }
}
