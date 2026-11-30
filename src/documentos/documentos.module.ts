import { Module } from '@nestjs/common';
import { DocumentosController } from './documentos.controller';
import { DocumentosHerramientas } from './documentos.herramientas';
import { DocumentosMcp } from './documentos.mcp';
import { DocumentosSeed } from './documentos.seed';
import { DocumentosService } from './documentos.service';

@Module({
  controllers: [DocumentosController, DocumentosMcp],
  providers: [DocumentosService, DocumentosHerramientas, DocumentosSeed],
  exports: [DocumentosService, DocumentosHerramientas],
})
export class DocumentosModule {}
