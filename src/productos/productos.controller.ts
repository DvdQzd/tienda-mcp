import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { AccesoService } from '../common/acceso.service';
import { vacioEsNoEnviado, ZodValidationPipe } from '../common/zod-validation.pipe';
import { ProductosVectorizacion } from './productos-vectorizacion.service';
import { ProductosService } from './productos.service';

const camposProducto = z.object({
  sku: z.string().trim().min(3).max(32),
  nombre: z.string().trim().min(2).max(120),
  descripcion: z.string().trim().max(2000),
  categoria: z.enum(['polera', 'poleron']),
  talla: z.enum(['S', 'M', 'L', 'XL']),
  color: z.string().trim().toLowerCase().min(3).max(20),
  precioClp: z.number().int().positive(),
  stock: z.number().int().min(0),
});
// Los defaults solo al crear: en un PATCH, un default pisaría el valor guardado
// (un cambio de precio dejaría la descripción en blanco).
const productoSchema = camposProducto.extend({
  descripcion: camposProducto.shape.descripcion.default(''),
  stock: camposProducto.shape.stock.default(0),
});
// El stock no se edita aquí: se ajusta con ajustarStock (atómico y con motivo).
const cambiosSchema = camposProducto.omit({ sku: true, stock: true }).partial();
const umbralSchema = z.object({ umbral: vacioEsNoEnviado(z.coerce.number().int().min(0).optional()) });

// La API REST de siempre. Leer es público; crear y editar, solo el equipo.
@Controller('productos')
export class ProductosController {
  constructor(
    private readonly productos: ProductosService,
    private readonly vectorizacion: ProductosVectorizacion,
    private readonly acceso: AccesoService,
  ) {}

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

  // Cuántos productos tienen embedding con el modelo actual.
  @Get('vectorizacion')
  estadoVectorizacion() {
    return this.vectorizacion.estado();
  }

  @Get(':sku')
  porSku(@Param('sku') sku: string) {
    return this.productos.porSku(sku);
  }

  @Post()
  crear(
    @Body(new ZodValidationPipe(productoSchema)) datos: z.infer<typeof productoSchema>,
    @Headers('x-staff-key') clave?: string,
  ) {
    this.soloEquipo(clave);
    return this.productos.crear(datos);
  }

  @Patch(':sku')
  actualizar(
    @Param('sku') sku: string,
    @Body(new ZodValidationPipe(cambiosSchema)) cambios: z.infer<typeof cambiosSchema>,
    @Headers('x-staff-key') clave?: string,
  ) {
    this.soloEquipo(clave);
    return this.productos.actualizar(sku, cambios);
  }

  private soloEquipo(clave?: string) {
    if (!this.acceso.esEquipo(clave)) throw new ForbiddenException('Solo el equipo puede editar productos');
  }
}
