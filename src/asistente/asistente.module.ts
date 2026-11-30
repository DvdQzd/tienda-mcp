import { Module } from '@nestjs/common';
import { ProductosModule } from '../productos/productos.module';
import { AsistenteController } from './asistente.controller';

// LlmModule es global: no hace falta importarlo aquí.
// ProductosModule sí, para usar ProductosService en la búsqueda.
@Module({
  imports: [ProductosModule],
  controllers: [AsistenteController],
})
export class AsistenteModule {}
