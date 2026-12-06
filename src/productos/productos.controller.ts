import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { vacioEsNoEnviado, ZodValidationPipe } from '../common/zod-validation.pipe';
import { ProductosService } from './productos.service';

const umbralSchema = z.object({ umbral: vacioEsNoEnviado(z.coerce.number().int().min(0).optional()) });

// La API REST de siempre. No la tocamos para agregar MCP.
@Controller('productos')
export class ProductosController {
  constructor(private readonly productos: ProductosService) {}

  @Get()
  buscar(@Query('q') q?: string) {
    return this.productos.buscar(q);
  }

  // Las mismas reglas que la herramienta MCP: entero, 0 o más (un "abc" responde 400, no []).
  // "?umbral=" vacío = no enviado: usa el 5 por defecto.
  @Get('stock-bajo')
  stockBajo(@Query(new ZodValidationPipe(umbralSchema)) { umbral }: z.infer<typeof umbralSchema>) {
    return this.productos.stockBajo(umbral);
  }

  @Get(':sku')
  porSku(@Param('sku') sku: string) {
    return this.productos.porSku(sku);
  }
}
