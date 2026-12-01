import { Module } from '@nestjs/common';
import { ConversacionesModule } from '../conversaciones/conversaciones.module';
import { DocumentosModule } from '../documentos/documentos.module';
import { ProductosModule } from '../productos/productos.module';
import { AsistenteController } from './asistente.controller';
import { AsistenteService } from './asistente.service';

// LlmModule y CommonModule son globales: no hace falta importarlos aquí.
@Module({
  imports: [ProductosModule, DocumentosModule, ConversacionesModule],
  controllers: [AsistenteController],
  providers: [AsistenteService],
  exports: [AsistenteService],
})
export class AsistenteModule {}
