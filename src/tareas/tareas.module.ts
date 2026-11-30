import { Module } from '@nestjs/common';
import { DocumentosModule } from '../documentos/documentos.module';
import { ProductosModule } from '../productos/productos.module';
import { ProcesadorTareas } from './procesador-tareas';
import { TareasController } from './tareas.controller';
import { TareasService } from './tareas.service';

@Module({
  imports: [ProductosModule, DocumentosModule],
  controllers: [TareasController],
  providers: [TareasService, ProcesadorTareas],
})
export class TareasModule {}
