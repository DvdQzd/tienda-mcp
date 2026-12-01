import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, UseFilters, UseGuards } from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { AccesoService } from '../common/acceso.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { LlmErrorFilter } from '../llm/llm-error.filter';
import { UsoService } from '../llm/uso.service';
import { TareasService } from './tareas.service';

const tareaSchema = z.object({ pregunta: z.string().trim().min(1).max(4000) });

// Para pedidos que toman varios pasos ("revisa el stock bajo y arma un pedido al
// proveedor"): la API responde al tiro con un id y el trabajo sigue en un worker.
@Controller('asistente/tareas')
@UseFilters(LlmErrorFilter)
@UseGuards(ThrottlerGuard) // crear tareas cuesta tokens: mismo límite que el chat
export class TareasController {
  constructor(
    private readonly tareas: TareasService,
    private readonly acceso: AccesoService,
    private readonly uso: UsoService,
  ) {}

  @Post()
  @HttpCode(202) // Accepted: recibido, se procesa después
  async crear(
    @Body(new ZodValidationPipe(tareaSchema)) { pregunta }: z.infer<typeof tareaSchema>,
    @Headers('x-staff-key') clave?: string,
  ) {
    await this.uso.verificar(); // no encolar trabajo que igual se va a rechazar
    const id = await this.tareas.crear({ pregunta, equipo: this.acceso.esEquipo(clave) });
    return { id, estado: 'waiting' };
  }

  @Get(':id')
  @SkipThrottle() // consultar el estado no cuesta nada y el cliente lo hace seguido
  estado(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    return this.tareas.estado(id);
  }
}
