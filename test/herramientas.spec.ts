import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { LanguageModelV4Content, LanguageModelV4GenerateResult } from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LLM_MODEL } from '../src/llm/llm.constants';
import { LlmService } from '../src/llm/llm.service';
import { ProductosHerramientas } from '../src/productos/productos.herramientas';
import { ProductosService } from '../src/productos/productos.service';

const CLAVE = 'clave-del-equipo-para-tests';

const uso = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};
const texto = (text: string): LanguageModelV4GenerateResult => ({
  content: [{ type: 'text', text }],
  finishReason: { unified: 'stop', raw: undefined },
  usage: uso,
  warnings: [],
});
let id = 0;
const llamar = (toolName: string, input: object): LanguageModelV4GenerateResult => ({
  content: [
    { type: 'tool-call', toolCallId: `c${++id}`, toolName, input: JSON.stringify(input) },
  ] as LanguageModelV4Content[],
  finishReason: { unified: 'tool-calls', raw: undefined },
  usage: uso,
  warnings: [],
});
const nombresDeTools = (modelo: MockLanguageModelV4) =>
  (modelo.doGenerateCalls[0].tools ?? []).map((t) => (t.type === 'function' ? t.name : t.id));

describe('ProductosHerramientas', () => {
  const herramientas = new ProductosHerramientas(new ProductosService());

  it('sin permiso de escritura solo entrega herramientas de lectura', () => {
    expect(Object.keys(herramientas.paraAiSdk({ puedeEscribir: false }))).toEqual([
      'buscar_productos',
      'consultar_stock',
      'productos_stock_bajo',
    ]);
  });

  it('con permiso agrega ajustar_stock', () => {
    expect(Object.keys(herramientas.paraAiSdk({ puedeEscribir: true }))).toContain('ajustar_stock');
  });
});

describe('LlmService.conversar', () => {
  const herramientas = new ProductosHerramientas(new ProductosService()).paraAiSdk({
    puedeEscribir: false,
  });

  it('ejecuta las herramientas, deja que el modelo corrija un error y responde', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [
        llamar('consultar_stock', { sku: 'POL-NEGRA-M' }), // SKU que no existe
        llamar('consultar_stock', { sku: 'POL-NEG-M' }),
        texto('Quedan 3 poleras negras talla M.'),
      ],
    });
    const r = await new LlmService(modelo).conversar({ pregunta: '¿stock?', herramientas });

    expect(r.texto).toBe('Quedan 3 poleras negras talla M.');
    expect(r.completa).toBe(true);
    expect(r.pasos).toEqual([
      { herramienta: 'consultar_stock', entrada: { sku: 'POL-NEGRA-M' }, ok: false },
      { herramienta: 'consultar_stock', entrada: { sku: 'POL-NEG-M' }, ok: true },
    ]);
    // El uso suma los tres pasos (10 + 10 + 10 de entrada, 5 + 5 + 5 de salida).
    expect(r.uso).toEqual({ entrada: 30, salida: 15 });
    // El modelo recibió el error de la primera llamada para poder corregir.
    expect(JSON.stringify(modelo.doGenerateCalls[1].prompt.at(-1))).toContain('No existe el SKU');
  });

  it('se detiene en maxPasos y marca la respuesta como incompleta', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: async () => llamar('productos_stock_bajo', {}),
    });
    const r = await new LlmService(modelo).conversar({ pregunta: 'loop', herramientas, maxPasos: 3 });

    expect(modelo.doGenerateCalls).toHaveLength(3);
    expect(r.completa).toBe(false);
  });
});

describe('POST /asistente/chat', () => {
  let app: INestApplication;
  let AppModule: typeof import('../src/app.module').AppModule;

  beforeAll(async () => {
    process.env.STAFF_API_KEY = CLAVE; // antes de cargar la app: ConfigModule lee el entorno al importarse
    ({ AppModule } = await import('../src/app.module'));
  });
  afterEach(() => app?.close());

  async function crearApp(modelo: MockLanguageModelV4) {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LLM_MODEL)
      .useValue(modelo)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    return request(app.getHttpServer());
  }

  it('un cliente no recibe la herramienta de escritura', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: texto('Hola') });
    const http = await crearApp(modelo);
    await http.post('/asistente/chat').send({ pregunta: 'hola' }).expect(200);
    expect(nombresDeTools(modelo)).not.toContain('ajustar_stock');
  });

  it('una clave equivocada tampoco habilita la escritura', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: texto('Hola') });
    const http = await crearApp(modelo);
    await http
      .post('/asistente/chat')
      .set('x-staff-key', 'otra-clave-cualquiera-123')
      .send({ pregunta: 'hola' })
      .expect(200);
    expect(nombresDeTools(modelo)).not.toContain('ajustar_stock');
  });

  it('el equipo puede ajustar stock conversando', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [
        llamar('ajustar_stock', { sku: 'POL-NEG-M', cantidad: 10, motivo: 'llegó mercadería' }),
        texto('Listo: POL-NEG-M quedó con 13 unidades.'),
      ],
    });
    const http = await crearApp(modelo);
    const res = await http
      .post('/asistente/chat')
      .set('x-staff-key', CLAVE)
      .send({ pregunta: 'llegaron 10 poleras negras M' })
      .expect(200);

    expect(res.body.pasos).toEqual([
      expect.objectContaining({ herramienta: 'ajustar_stock', ok: true }),
    ]);
    const producto = await http.get('/productos/POL-NEG-M').expect(200);
    expect(producto.body.stock).toBe(13);
  });

  it('un ajuste imposible falla dentro de la herramienta y el stock no cambia', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [
        llamar('ajustar_stock', { sku: 'POL-NEG-M', cantidad: -100, motivo: 'merma' }),
        texto('No pude: solo hay 3 unidades.'),
      ],
    });
    const http = await crearApp(modelo);
    const res = await http
      .post('/asistente/chat')
      .set('x-staff-key', CLAVE)
      .send({ pregunta: 'resta 100' })
      .expect(200);

    expect(res.body.pasos[0]).toMatchObject({ herramienta: 'ajustar_stock', ok: false });
    expect((await http.get('/productos/POL-NEG-M')).body.stock).toBe(3);
  });

  it('si se acaban los pasos, responde con un mensaje claro', async () => {
    const http = await crearApp(
      new MockLanguageModelV4({ doGenerate: async () => llamar('productos_stock_bajo', {}) }),
    );
    const res = await http.post('/asistente/chat').send({ pregunta: 'loop' }).expect(200);
    expect(res.body.completa).toBe(false);
    expect(res.body.respuesta).toMatch(/No alcancé a terminar/);
  });
});
