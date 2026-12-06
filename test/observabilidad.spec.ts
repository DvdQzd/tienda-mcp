import type { INestApplication } from '@nestjs/common';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { DataSource } from 'typeorm';
import { afterEach, describe, expect, it } from 'vitest';
import { redactar, vistaPrevia } from '../src/observabilidad/redactar';
import { CLAVE_EQUIPO, crearApp, llamar, texto } from './helpers';

const trazas = (app: INestApplication) =>
  app.get(DataSource).query('SELECT * FROM trazas_llm ORDER BY id');

describe('Redacción de datos personales', () => {
  it('tapa email, RUT, celular y tarjeta', () => {
    const original =
      'Soy ana.perez+tienda@gmail.com, RUT 12.345.678-K, cel +56 9 8765 4321, tarjeta 4111 1111 1111 1111';
    const limpio = redactar(original);
    expect(limpio).toBe('Soy [email], RUT [rut], cel [telefono], tarjeta [tarjeta]');
  });

  it.each(['+56 9 8765 4321', '+56987654321', '56987654321', '9 8765 4321', '987654321'])('tapa el celular %s', (cel) => {
    expect(redactar(`llámame al ${cel}`)).toBe('llámame al [telefono]');
  });

  it('no toca SKUs, precios ni tallas', () => {
    const texto = 'POL-NEG-M a $12.990, talla L, quedan 3';
    expect(redactar(texto)).toBe(texto);
  });

  it('la vista previa es corta y ya viene redactada', () => {
    const vista = vistaPrevia(`escríbeme a ana@correo.cl ${'x'.repeat(300)}`)!;
    expect(vista.startsWith('escríbeme a [email]')).toBe(true);
    expect(vista.length).toBeLessThanOrEqual(201);
  });
});

describe('Trazas de cada llamada al modelo', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('el chat deja una traza con request id, herramientas, tokens y costo', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: [llamar('buscar_productos', { texto: 'gris' }), texto('Tenemos el polerón canguro gris.')],
      }),
    });
    app = t.app;

    const res = await t.http
      .post('/asistente/chat')
      .set('x-request-id', 'req-de-prueba-123')
      .send({ pregunta: '¿Tienen polerones grises? Mi correo es ana@correo.cl' })
      .expect(200);
    expect(res.headers['x-request-id']).toBe('req-de-prueba-123');

    const [traza] = await trazas(app);
    expect(traza).toMatchObject({
      request_id: 'req-de-prueba-123',
      origen: 'POST /asistente/chat',
      operacion: 'conversar',
      modelo: 'mock-provider/mock-model-id',
      resultado: 'ok',
      pasos: 2,
      herramientas: ['buscar_productos'],
      tokens_entrada: 20, // dos llamadas de 10
      tokens_salida: 10,
    });
    // Precios de 1 y 5 dólares por millón de tokens: (20 × 1 + 10 × 5) / 1.000.000 = 0,00007
    expect(Number(traza.costo_usd)).toBeCloseTo(0.00007, 8);
    expect(traza.vista_previa).toContain('[email]');
    expect(traza.vista_previa).not.toContain('ana@correo.cl');
    expect(traza.duracion_ms).toBeGreaterThanOrEqual(0);
  });

  it('sin x-request-id, la app genera uno y lo devuelve', async () => {
    const t = await crearApp({ modelo: new MockLanguageModelV4({ doGenerate: texto('Hola') }) });
    app = t.app;
    const res = await t.http.post('/asistente/preguntar').send({ pregunta: 'hola' }).expect(200);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const [traza] = await trazas(app);
    expect(traza).toMatchObject({ request_id: res.headers['x-request-id'], operacion: 'generar' });
  });

  it('un error del proveedor también queda registrado', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: async () => {
          throw new APICallError({
            message: 'Invalid API key',
            url: 'https://api.proveedor.test',
            requestBodyValues: {},
            statusCode: 401,
            isRetryable: false,
          });
        },
      }),
    });
    app = t.app;
    await t.http.post('/asistente/chat').send({ pregunta: 'hola' }).expect(502);
    const [traza] = await trazas(app);
    expect(traza).toMatchObject({ operacion: 'conversar', resultado: 'error' });
    expect(traza.error).toContain('Invalid API key');
  });

  it('las tareas en segundo plano usan el id del job como request id', async () => {
    const t = await crearApp({ modelo: new MockLanguageModelV4({ doGenerate: texto('Listo') }) });
    app = t.app;
    const { body } = await t.http.post('/asistente/tareas').send({ pregunta: 'hola' }).expect(202);
    await expect
      .poll(async () => (await trazas(app))[0]?.request_id, { timeout: 5_000, interval: 50 })
      .toBe(`tarea:${body.id}`);
    expect((await trazas(app))[0].origen).toBe('tarea');
  });
});

describe('GET /observabilidad', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('resume llamadas, errores, latencia, costo y herramientas', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: [llamar('productos_stock_bajo', {}), texto('Hay varios.'), texto('Hola')],
      }),
    });
    app = t.app;
    await t.http.post('/asistente/chat').send({ pregunta: 'stock bajo' }).expect(200);
    await t.http.post('/asistente/preguntar').send({ pregunta: 'hola' }).expect(200);

    const res = await t.http.get('/observabilidad/resumen?dias=1').set('x-staff-key', CLAVE_EQUIPO).expect(200);
    expect(res.body.total).toMatchObject({ llamadas: 2, errores: 0 });
    expect(res.body.total.costo_usd).toBeGreaterThan(0);
    expect(res.body.grupos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ operacion: 'conversar', origen: 'POST /asistente/chat', llamadas: 1 }),
        expect.objectContaining({ operacion: 'generar', origen: 'POST /asistente/preguntar', llamadas: 1 }),
      ]),
    );
    expect(res.body.grupos[0]).toHaveProperty('p95_ms');
    expect(res.body.herramientas).toEqual([{ herramienta: 'productos_stock_bajo', veces: 1 }]);
  });

  it('las llamadas se filtran por resultado o por request id', async () => {
    const t = await crearApp({ modelo: new MockLanguageModelV4({ doGenerate: texto('Hola') }) });
    app = t.app;
    const { headers } = await t.http.post('/asistente/preguntar').send({ pregunta: 'hola' }).expect(200);

    const porId = await t.http
      .get(`/observabilidad/llamadas?requestId=${headers['x-request-id']}`)
      .set('x-staff-key', CLAVE_EQUIPO)
      .expect(200);
    expect(porId.body).toHaveLength(1);
    const errores = await t.http.get('/observabilidad/llamadas?resultado=error').set('x-staff-key', CLAVE_EQUIPO).expect(200);
    expect(errores.body).toEqual([]);
  });

  it('dias o limite vacíos usan el valor por defecto; un texto responde 400', async () => {
    const t = await crearApp();
    app = t.app;
    const get = (ruta: string) => t.http.get(ruta).set('x-staff-key', CLAVE_EQUIPO);
    await get('/observabilidad/resumen?dias=').expect(200);
    await get('/observabilidad/llamadas?limite=').expect(200);
    await get('/observabilidad/resumen?dias=abc').expect(400);
    await get('/observabilidad/llamadas?limite=0').expect(400);
  });

  it('sin la clave del equipo responde 403', async () => {
    const t = await crearApp();
    app = t.app;
    await t.http.get('/observabilidad/resumen').expect(403);
    await t.http.get('/observabilidad/llamadas').set('x-staff-key', 'otra-clave-cualquiera').expect(403);
  });
});
