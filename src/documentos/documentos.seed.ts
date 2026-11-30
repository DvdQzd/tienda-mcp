import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { DocumentosService } from './documentos.service';

// Indexa las políticas si no hay documentos o si se indexaron con otro modelo de
// embeddings (comparar vectores de modelos distintos no tiene sentido).
// Si cambias el texto de una política, re-indexa con POST /documentos/indexar.
@Injectable()
export class DocumentosSeed implements OnApplicationBootstrap {
  constructor(private readonly documentos: DocumentosService) {}

  async onApplicationBootstrap() {
    if (await this.documentos.desactualizados()) await this.documentos.indexarCarpeta();
  }
}
