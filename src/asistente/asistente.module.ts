import { Module } from '@nestjs/common';
import { AsistenteController } from './asistente.controller';

// LlmModule es global: no hace falta importarlo aquí.
@Module({ controllers: [AsistenteController] })
export class AsistenteModule {}
