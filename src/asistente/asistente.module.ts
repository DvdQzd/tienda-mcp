import { Module } from '@nestjs/common';
import { DocumentosModule } from '../documentos/documentos.module';
import { ProductosModule } from '../productos/productos.module';
import { AsistenteController } from './asistente.controller';

// LlmModule y CommonModule son globales: no hace falta importarlos aquí.
@Module({
  imports: [ProductosModule, DocumentosModule],
  controllers: [AsistenteController],
})
export class AsistenteModule {}
