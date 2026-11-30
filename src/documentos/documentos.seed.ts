import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { DocumentosService } from './documentos.service';

// Indexa las políticas la primera vez (sin documentos). Después se re-indexa a mano
// con POST /documentos/indexar cuando cambian.
@Injectable()
export class DocumentosSeed implements OnApplicationBootstrap {
  constructor(private readonly documentos: DocumentosService) {}

  async onApplicationBootstrap() {
    if ((await this.documentos.cantidad()) === 0) await this.documentos.indexarCarpeta();
  }
}
