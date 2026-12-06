import { Body, Controller, Headers, HttpCode, Post, Res, UseFilters, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { AccesoService } from '../common/acceso.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { LlmErrorFilter, responderTimeout } from '../llm/llm-error.filter';
import { LlmService } from '../llm/llm.service';
import { AsistenteService } from './asistente.service';

const INSTRUCCIONES = `Eres el asistente de una tienda online chilena de poleras y polerones.
Responde en español de Chile, breve y amable.
Todavía no tienes acceso al catálogo ni al stock: si te preguntan por eso, dilo con honestidad.`;

const preguntaSchema = z.object({
  pregunta: z.string().trim().min(1).max(2000),
});
type PreguntaDto = z.infer<typeof preguntaSchema>;

// Un mensaje del chat trae una pregunta, o la respuesta del equipo a una acción pendiente.
const chatSchema = z
  .object({
    conversacionId: z.uuid().optional(), // sin id = conversación nueva
    pregunta: z.string().trim().min(1).max(2000).optional(),
    aprobaciones: z
      .array(
        z.object({
          aprobacionId: z.string().min(1).max(100),
          aprobar: z.boolean(),
          motivo: z.string().max(500).optional(),
        }),
      )
      .min(1)
      .max(10)
      .optional(),
  })
  .refine((b) => Boolean(b.pregunta) !== Boolean(b.aprobaciones), {
    message: 'Envía una pregunta o las aprobaciones (no ambas)',
  })
  .refine((b) => !b.aprobaciones || b.conversacionId, {
    message: 'Para aprobar hace falta el conversacionId',
    path: ['conversacionId'],
  });
type ChatDto = z.infer<typeof chatSchema>;

// Cada pregunta cuesta tokens: el throttler limita cuántas acepta por minuto y por IP
// (LIMITE_ASISTENTE_POR_MINUTO). Detrás de un proxy, la IP sale de X-Forwarded-For (trust proxy).
@Controller('asistente')
@UseFilters(LlmErrorFilter)
@UseGuards(ThrottlerGuard)
export class AsistenteController {
  constructor(
    private readonly llm: LlmService,
    private readonly asistente: AsistenteService,
    private readonly acceso: AccesoService,
  ) {}

  // Respuesta completa de una vez.
  @Post('preguntar')
  @HttpCode(200)
  async preguntar(@Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto) {
    const { texto, uso } = await this.llm.generar({ instrucciones: INSTRUCCIONES, pregunta });
    return { respuesta: texto, uso };
  }

  // La misma respuesta, pero llega palabra por palabra (curl -N para verlo).
  @Post('stream')
  async stream(
    @Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto,
    @Res() res: Response,
  ) {
    const corte = new AbortController();
    res.on('close', () => corte.abort()); // el cliente cerró la conexión

    const resultado = await this.llm.transmitir({ instrucciones: INSTRUCCIONES, pregunta }, corte.signal);

    // Recorremos el stream nosotros mismos: si el proveedor falla ANTES del primer
    // texto, todavía podemos responder con el status correcto. Si falla después,
    // el error va como último fragmento, con el mismo código (el filtro se encarga).
    for await (const parte of resultado.stream) {
      if (parte.type === 'error') throw parte.error;
      // Un timeout llega como 'abort' (no como 'error'). Si no fue el cliente el que cortó,
      // respondemos 504 en vez de un 200 vacío o de un texto cortado sin aviso.
      if (parte.type === 'abort' && !corte.signal.aborted) return responderTimeout(res);
      if (parte.type === 'text-delta') {
        if (!res.headersSent) res.status(200).type('text/plain; charset=utf-8');
        res.write(parte.text);
      }
    }
    res.end();
  }

  // El modelo entiende el mensaje y devuelve filtros; el código busca con ellos.
  @Post('buscar')
  @HttpCode(200)
  async buscar(@Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto) {
    const resultado = await this.asistente.buscar(pregunta);
    if (resultado.entendido) return resultado;
    // Plan B: una respuesta útil en vez de un 500.
    return {
      ...resultado,
      productos: [],
      sugerencia: 'No entendí la búsqueda. Prueba con algo como "polerón gris talla L".',
    };
  }

  // El asistente con herramientas y memoria: la conversación se guarda en Postgres
  // y se le manda al modelo en cada pregunta (el modelo no recuerda nada por sí solo).
  // Si el modelo propone ajustar stock, la respuesta trae "pendientes" y el equipo
  // las aprueba o rechaza con otro POST: { conversacionId, aprobaciones: [{ aprobacionId, aprobar }] }.
  @Post('chat')
  @HttpCode(200)
  chat(
    @Body(new ZodValidationPipe(chatSchema)) cuerpo: ChatDto,
    @Headers('x-staff-key') claveEquipo?: string,
  ) {
    return this.asistente.chat({ ...cuerpo, equipo: this.acceso.esEquipo(claveEquipo) });
  }
}
