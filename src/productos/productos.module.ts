import { Module } from '@nestjs/common';
import { ProductosController } from './productos.controller';
import { ProductosHerramientas } from './productos.herramientas';
import { ProductosMcp } from './productos.mcp';
import { ProductosService } from './productos.service';

// Un módulo por dominio. El service se exporta para que otros módulos
// (por ejemplo el asistente) lo reutilicen sin duplicar lógica.
@Module({
  controllers: [ProductosController, ProductosMcp],
  providers: [ProductosService, ProductosHerramientas],
  exports: [ProductosService, ProductosHerramientas],
})
export class ProductosModule {}
