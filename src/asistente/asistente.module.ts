import { Module } from '@nestjs/common';
import { AccesoService } from '../common/acceso.service';
import { ProductosModule } from '../productos/productos.module';
import { AsistenteController } from './asistente.controller';

// LlmModule es global: no hace falta importarlo aquí.
// ProductosModule sí, para usar ProductosService en la búsqueda.
@Module({
  imports: [ProductosModule],
  controllers: [AsistenteController],
  providers: [AccesoService],
})
export class AsistenteModule {}
