import { Module } from '@nestjs/common';
import { ConversacionesModule } from '../conversaciones/conversaciones.module';
import { DocumentosModule } from '../documentos/documentos.module';
import { ProductosModule } from '../productos/productos.module';
import { AsistenteController } from './asistente.controller';

// LlmModule y CommonModule son globales: no hace falta importarlos aquí.
@Module({
  imports: [ProductosModule, DocumentosModule, ConversacionesModule],
  controllers: [AsistenteController],
})
export class AsistenteModule {}
