import { Body, Controller, ForbiddenException, Get, Headers, HttpCode, Param, Post, Query, UseFilters, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { AccesoService } from '../common/acceso.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { LlmErrorFilter } from '../llm/llm-error.filter';
import { PostventaChatService } from './postventa-chat.service';
import { PostventaService } from './postventa.service';

const chatSchema = z.object({
  pregunta: z.string().trim().min(1).max(2000),
  conversacionId: z.uuid().optional(),
});
const listarSchema = z.object({ estado: z.enum(['pendiente', 'aprobada', 'rechazada']).default('pendiente') });
const resolverSchema = z
  .object({ aprobar: z.boolean(), nota: z.string().trim().max(500).optional() })
  .refine((b) => b.aprobar || Boolean(b.nota), { message: 'Para rechazar hay que escribir una nota', path: ['nota'] });

@Controller('postventa')
@UseFilters(LlmErrorFilter)
export class PostventaController {
  constructor(
    private readonly chatPostventa: PostventaChatService,
    private readonly postventa: PostventaService,
    private readonly acceso: AccesoService,
  ) {}

  // El chat de los clientes: cada pregunta cuesta tokens, mismo límite por IP que el asistente.
  @Post('chat')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  chat(@Body(new ZodValidationPipe(chatSchema)) cuerpo: z.infer<typeof chatSchema>) {
    return this.chatPostventa.chat(cuerpo);
  }

  // Para el equipo (también disponible por MCP, con login de GitHub).
  @Get('solicitudes')
  listar(
    @Query(new ZodValidationPipe(listarSchema)) { estado }: z.infer<typeof listarSchema>,
    @Headers('x-staff-key') clave?: string,
  ) {
    this.exigirEquipo(clave);
    return this.postventa.listar(estado);
  }

  @Post('solicitudes/:id/resolver')
  @HttpCode(200)
  resolver(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(resolverSchema)) { aprobar, nota }: z.infer<typeof resolverSchema>,
    @Headers('x-staff-key') clave?: string,
  ) {
    this.exigirEquipo(clave);
    return this.postventa.resolver(id, { aprobar, nota, por: 'equipo (clave compartida)' });
  }

  private exigirEquipo(clave?: string) {
    if (!this.acceso.esEquipo(clave)) throw new ForbiddenException('Solo el equipo puede ver y resolver solicitudes');
  }
}
