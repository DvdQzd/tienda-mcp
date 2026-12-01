import type { INestApplication } from '@nestjs/common';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { LlmService } from '../src/llm/llm.service';
import { ProductosHerramientas } from '../src/productos/productos.herramientas';
import { ProductosService } from '../src/productos/productos.service';
import { CLAVE_EQUIPO, crearApp, llamar, texto } from './helpers';

const nombresDeTools = (modelo: MockLanguageModelV4) =>
  (modelo.doGenerateCalls[0].tools ?? []).map((t) => (t.type === 'function' ? t.name : t.id));

describe('ProductosHerramientas', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('sin permiso de escritura solo entrega herramientas de lectura', async () => {
    ({ app } = await crearApp());
    const herramientas = app.get(ProductosHerramientas);
    expect(Object.keys(herramientas.paraAiSdk({ puedeEscribir: false }))).toEqual([
      'buscar_productos',
      'consultar_stock',
      'productos_stock_bajo',
      'recomendar_productos',
    ]);
    expect(Object.keys(herramientas.paraAiSdk({ puedeEscribir: true }))).toContain('ajustar_stock');
  });
});

describe('LlmService.conversar', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('ejecuta las herramientas, deja que el modelo corrija un error y responde', async () => {
    ({ app } = await crearApp());
    const herramientas = app.get(ProductosHerramientas).paraAiSdk({ puedeEscribir: false });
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
    expect(JSON.stringify(modelo.doGenerateCalls[1].prompt.at(-1))).toContain('No existe el SKU');
  });

  it('se detiene en maxPasos y marca la respuesta como incompleta', async () => {
    ({ app } = await crearApp());
    const herramientas = app.get(ProductosHerramientas).paraAiSdk({ puedeEscribir: false });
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
  afterEach(() => app?.close());

  it('un cliente no recibe la herramienta de escritura, pero sí la de políticas', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: texto('Hola') });
    const t = await crearApp({ modelo });
    app = t.app;
    await t.http.post('/asistente/chat').send({ pregunta: 'hola' }).expect(200);
    expect(nombresDeTools(modelo)).not.toContain('ajustar_stock');
    expect(nombresDeTools(modelo)).toContain('buscar_politicas');
  });

  it('una clave equivocada tampoco habilita la escritura', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: texto('Hola') });
    const t = await crearApp({ modelo });
    app = t.app;
    await t.http
      .post('/asistente/chat')
      .set('x-staff-key', 'otra-clave-cualquiera-123')
      .send({ pregunta: 'hola' })
      .expect(200);
    expect(nombresDeTools(modelo)).not.toContain('ajustar_stock');
  });

  // Desde el módulo 8, ajustar_stock queda pendiente hasta que alguien del equipo lo aprueba.
  const pedirYAprobar = async (http: Awaited<ReturnType<typeof crearApp>>['http'], pregunta: string) => {
    const pedido = await http.post('/asistente/chat').set('x-staff-key', CLAVE_EQUIPO).send({ pregunta }).expect(200);
    expect(pedido.body.estado).toBe('esperando_aprobacion');
    const [pendiente] = pedido.body.pendientes;
    return http
      .post('/asistente/chat')
      .set('x-staff-key', CLAVE_EQUIPO)
      .send({ conversacionId: pedido.body.conversacionId, aprobaciones: [{ aprobacionId: pendiente.aprobacionId, aprobar: true }] })
      .expect(200);
  };

  it('el equipo puede ajustar stock conversando (con aprobación)', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: [
          llamar('ajustar_stock', { sku: 'POL-NEG-M', cantidad: 10, motivo: 'llegó mercadería' }),
          texto('Listo: POL-NEG-M quedó con 13 unidades.'),
        ],
      }),
    });
    app = t.app;
    const res = await pedirYAprobar(t.http, 'llegaron 10 poleras negras M');

    expect(res.body.estado).toBe('completa');
    expect(res.body.pasos).toEqual([expect.objectContaining({ herramienta: 'ajustar_stock', ok: true })]);
    expect((await t.http.get('/productos/POL-NEG-M').expect(200)).body.stock).toBe(13);
  });

  it('un ajuste imposible falla dentro de la herramienta y el stock no cambia', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: [
          llamar('ajustar_stock', { sku: 'POL-NEG-M', cantidad: -100, motivo: 'merma' }),
          texto('No pude: solo hay 3 unidades.'),
        ],
      }),
    });
    app = t.app;
    const res = await pedirYAprobar(t.http, 'resta 100');

    expect(res.body.pasos[0]).toMatchObject({ herramienta: 'ajustar_stock', ok: false });
    expect((await t.http.get('/productos/POL-NEG-M')).body.stock).toBe(3);
  });

  it('si se acaban los pasos, responde con un mensaje claro', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({ doGenerate: async () => llamar('productos_stock_bajo', {}) }),
    });
    app = t.app;
    const res = await t.http.post('/asistente/chat').send({ pregunta: 'loop' }).expect(200);
    expect(res.body.completa).toBe(false);
    expect(res.body.respuesta).toMatch(/No alcancé a terminar/);
  });
});

describe('Búsqueda por texto', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('entiende plurales, femenino y tallas como palabra exacta', async () => {
    const t = await crearApp();
    app = t.app;
    const productos = app.get(ProductosService);
    const skus = async (texto: string) => (await productos.buscar(texto)).map((p) => p.sku);

    expect(await skus('polerones grises')).toEqual(expect.arrayContaining(['PLN-GRI-L', 'PLN-GRI-XL']));
    expect(await skus('poleras negras talla m')).toContain('POL-NEG-M');
    expect(await skus('canguro l')).toEqual(['PLN-GRI-L']); // "l" es la talla, no cualquier "l"
    expect(await skus('100%')).toEqual([]); // % se busca literal, no como comodín
  });
});

