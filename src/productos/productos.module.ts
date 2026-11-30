import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Producto } from './producto.entity';
import { ProductosController } from './productos.controller';
import { ProductosHerramientas } from './productos.herramientas';
import { ProductosMcp } from './productos.mcp';
import { ProductosVectorizacion } from './productos-vectorizacion.service';
import { ProcesadorVectorizacion } from './procesador-vectorizacion';
import { ProductosSeed } from './productos.seed';
import { ProductosService } from './productos.service';

// Un módulo por dominio. El service se exporta para que otros módulos
// (por ejemplo el asistente) lo reutilicen sin duplicar lógica.
@Module({
  imports: [TypeOrmModule.forFeature([Producto])],
  controllers: [ProductosController, ProductosMcp],
  providers: [
    ProductosService,
    ProductosHerramientas,
    ProductosSeed,
    ProductosVectorizacion,
    ProcesadorVectorizacion,
  ],
  exports: [ProductosService, ProductosHerramientas, ProductosSeed, ProductosVectorizacion],
})
export class ProductosModule {}
