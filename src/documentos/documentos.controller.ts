import { Controller, ForbiddenException, Get, Headers, Post, Query, UseFilters, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { AccesoService } from '../common/acceso.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { LlmErrorFilter } from '../llm/llm-error.filter';
import { DocumentosService } from './documentos.service';

const buscarSchema = z.object({ q: z.string().trim().min(3).max(500) });

// Los errores del proveedor de embeddings (API key, límites) responden 502/429 claros, no 500.
@Controller('documentos')
@UseFilters(LlmErrorFilter)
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

  // Para probar la búsqueda semántica sin pasar por el modelo. Es pública y cada búsqueda
  // cuesta un embedding: texto acotado y el mismo límite por IP que el asistente.
  @Get('buscar')
  @UseGuards(ThrottlerGuard)
  buscar(@Query(new ZodValidationPipe(buscarSchema)) { q }: z.infer<typeof buscarSchema>) {
    return this.documentos.buscar(q);
  }
}
