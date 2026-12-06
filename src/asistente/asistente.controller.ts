import { Body, Controller, Headers, HttpCode, Post, Res, UseFilters } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AccesoService } from '../common/acceso.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { LlmErrorFilter, responderTimeout } from '../llm/llm-error.filter';
import { ExtraccionFallidaError, LlmService } from '../llm/llm.service';
import { DocumentosHerramientas } from '../documentos/documentos.herramientas';
import { ProductosHerramientas } from '../productos/productos.herramientas';
import { ProductosService } from '../productos/productos.service';
import { crearSchemaFiltros } from './filtros.schema';

const INSTRUCCIONES = `Eres el asistente de una tienda online chilena de poleras y polerones.
Responde en español de Chile, breve y amable.
Todavía no tienes acceso al catálogo ni al stock: si te preguntan por eso, dilo con honestidad.`;

const INSTRUCCIONES_CHAT = `Eres el asistente de una tienda online chilena de poleras y polerones.
Responde en español de Chile, breve y amable. Precios en pesos chilenos, con formato $12.990.
Para cualquier dato de productos, precios o stock usa las herramientas: nunca inventes ni supongas.
Para preguntas sobre despacho, cambios, devoluciones, cuidado de prendas, tallas o pagos,
usa buscar_politicas y responde solo con lo que digan los fragmentos, citando la fuente
(por ejemplo: "según la política de Cambios y devoluciones..."). Si no encuentras la
respuesta en las políticas, dilo y sugiere escribir a la tienda.
Si una herramienta falla, revisa lo que enviaste y corrige antes de rendirte.`;

const INSTRUCCIONES_EQUIPO = `${INSTRUCCIONES_CHAT}
Hablas con alguien del equipo de la tienda. Antes de ajustar stock, confirma que tienes
el SKU exacto, la cantidad y el motivo; si falta algo, pregunta en vez de ajustar.`;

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
    private readonly herramientas: ProductosHerramientas,
    private readonly herramientasDocumentos: DocumentosHerramientas,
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
    const schema = crearSchemaFiltros(await this.productos.opciones());
    try {
      const filtros = await this.llm.extraer({
        schema,
        instrucciones: INSTRUCCIONES_FILTROS,
        texto: pregunta,
      });
      return { entendido: true, filtros, productos: await this.productos.filtrar(filtros) };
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

  // El asistente con herramientas: decide qué consultar, lo consulta y responde.
  @Post('chat')
  @HttpCode(200)
  async chat(
    @Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto,
    @Headers('x-staff-key') claveEquipo?: string,
  ) {
    const equipo = this.acceso.esEquipo(claveEquipo);
    const resultado = await this.llm.conversar({
      instrucciones: equipo ? INSTRUCCIONES_EQUIPO : INSTRUCCIONES_CHAT,
      pregunta,
      herramientas: {
        ...this.herramientas.paraAiSdk({ puedeEscribir: equipo }),
        ...this.herramientasDocumentos.paraAiSdk(),
      },
      maxPasos: 5,
    });
    return {
      respuesta: resultado.completa
        ? resultado.texto
        : 'No alcancé a terminar la consulta. ¿Puedes hacer una pregunta más específica?',
      completa: resultado.completa,
      pasos: resultado.pasos,
      uso: resultado.uso,
    };
  }
}
