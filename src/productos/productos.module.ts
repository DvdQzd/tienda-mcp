import { Module } from '@nestjs/common';
import { ProductosController } from './productos.controller';
import { ProductosMcp } from './productos.mcp';
import { ProductosService } from './productos.service';

// Un módulo por dominio. El service se exporta para que otros módulos
// (por ejemplo el asistente) lo reutilicen sin duplicar lógica.
@Module({
  controllers: [ProductosController, ProductosMcp],
  providers: [ProductosService],
  exports: [ProductosService],
})
export class ProductosModule {}
