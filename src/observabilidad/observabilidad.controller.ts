import { Controller, ForbiddenException, Get, Headers, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccesoService } from '../common/acceso.service';
import { vacioEsNoEnviado, ZodValidationPipe } from '../common/zod-validation.pipe';
import { TrazasService } from './trazas.service';

// "?dias=" o "?limite=" vacíos = no enviados: usan el valor por defecto.
const resumenSchema = z.object({ dias: vacioEsNoEnviado(z.coerce.number().int().min(1).max(90).default(7)) });
const llamadasSchema = z.object({
  limite: vacioEsNoEnviado(z.coerce.number().int().min(1).max(500).default(50)),
  resultado: z.enum(['ok', 'error', 'cortada', 'esperando_aprobacion', 'formato_invalido']).optional(),
  requestId: z.string().max(64).optional(),
});

// Las trazas muestran fragmentos de lo que escriben los clientes: solo para el equipo.
@Controller('observabilidad')
export class ObservabilidadController {
  constructor(
    private readonly trazas: TrazasService,
    private readonly acceso: AccesoService,
  ) {}

  @Get('resumen')
  resumen(
    @Query(new ZodValidationPipe(resumenSchema)) { dias }: z.infer<typeof resumenSchema>,
    @Headers('x-staff-key') clave?: string,
  ) {
    this.exigirEquipo(clave);
    return this.trazas.resumen(dias);
  }

  @Get('llamadas')
  llamadas(
    @Query(new ZodValidationPipe(llamadasSchema)) filtro: z.infer<typeof llamadasSchema>,
    @Headers('x-staff-key') clave?: string,
  ) {
    this.exigirEquipo(clave);
    return this.trazas.recientes(filtro);
  }

  private exigirEquipo(clave?: string) {
    if (!this.acceso.esEquipo(clave)) throw new ForbiddenException('Solo el equipo puede ver las trazas');
  }
}
