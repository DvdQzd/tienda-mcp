import { Controller, ForbiddenException, Get, Headers, Post, Query } from '@nestjs/common';
import { AccesoService } from '../common/acceso.service';
import { DocumentosService } from './documentos.service';

@Controller('documentos')
export class DocumentosController {
  constructor(
    private readonly documentos: DocumentosService,
    private readonly acceso: AccesoService,
  ) {}

  // Re-vectoriza las políticas (docs/politicas/*.md). Cuesta tokens: solo el equipo.
  @Post('indexar')
  async indexar(@Headers('x-staff-key') clave?: string) {
    if (!this.acceso.esEquipo(clave)) throw new ForbiddenException('Solo el equipo puede indexar');
    return this.documentos.indexarCarpeta();
  }

  // Para probar la búsqueda semántica sin pasar por el modelo.
  @Get('buscar')
  buscar(@Query('q') q = '') {
    return this.documentos.buscar(q);
  }
}
