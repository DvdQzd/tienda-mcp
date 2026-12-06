import { Body, Controller, HttpCode, Post, Res, UseFilters } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { LlmErrorFilter, responderTimeout } from '../llm/llm-error.filter';
import { ExtraccionFallidaError, LlmService } from '../llm/llm.service';
import { ProductosService } from '../productos/productos.service';
import { crearSchemaFiltros } from './filtros.schema';

const INSTRUCCIONES = `Eres el asistente de una tienda online chilena de poleras y polerones.
Responde en español de Chile, breve y amable.
Todavía no tienes acceso al catálogo ni al stock: si te preguntan por eso, dilo con honestidad.`;

const preguntaSchema = z.object({
  pregunta: z.string().trim().min(1).max(2000),
});
type PreguntaDto = z.infer<typeof preguntaSchema>;

const INSTRUCCIONES_FILTROS = `Convierte el mensaje de un cliente de una tienda chilena de poleras
y polerones en filtros de búsqueda. Completa solo lo que el cliente dijo; no adivines.`;

@Controller('asistente')
@UseFilters(LlmErrorFilter)
export class AsistenteController {
  constructor(
    private readonly llm: LlmService,
    private readonly productos: ProductosService,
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

    const resultado = this.llm.transmitir({ instrucciones: INSTRUCCIONES, pregunta }, corte.signal);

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
    const schema = crearSchemaFiltros(this.productos.opciones());
    try {
      const filtros = await this.llm.extraer({
        schema,
        instrucciones: INSTRUCCIONES_FILTROS,
        texto: pregunta,
      });
      return { entendido: true, filtros, productos: this.productos.filtrar(filtros) };
    } catch (error) {
      if (!(error instanceof ExtraccionFallidaError)) throw error;
      // Plan B: una respuesta útil en vez de un 500.
      return {
        entendido: false,
        filtros: null,
        productos: [],
        sugerencia: 'No entendí la búsqueda. Prueba con algo como "polerón gris talla L".',
      };
    }
  }
}
