import { Global, Module } from '@nestjs/common';
import { ObservabilidadController } from './observabilidad.controller';
import { TrazasService } from './trazas.service';

// Global: LlmService (y cualquiera que llame al modelo) registra trazas sin importar nada.
@Global()
@Module({
  controllers: [ObservabilidadController],
  providers: [TrazasService],
  exports: [TrazasService],
})
export class ObservabilidadModule {}
