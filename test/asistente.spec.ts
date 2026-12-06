import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APICallError } from 'ai';
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { LLM_MODEL } from '../src/llm/llm.constants';
import { crearModeloMock } from '../src/llm/modelo-mock';

// Levanta la app completa reemplazando solo el modelo. Ningún test llama a una API real.
async function crearApp(modelo: MockLanguageModelV4): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(LLM_MODEL)
    .useValue(modelo)
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}

const keyInvalida = () =>
  new APICallError({
    message: 'invalid x-api-key',
    url: 'https://api.ejemplo.com',
    requestBodyValues: {},
    statusCode: 401,
    isRetryable: false,
  });

// Un error reintentable del proveedor (429, 504). retry-after-ms: 0 = los reintentos no esperan.
const errorDelProveedor = (statusCode: number) =>
  new APICallError({
    message: `error ${statusCode} del proveedor`,
    url: 'https://api.ejemplo.com',
    requestBodyValues: {},
    statusCode,
    responseHeaders: { 'retry-after-ms': '0' },
  });

// Manda un pedazo de texto y después falla, como un proveedor que se cae a mitad de respuesta.
const fallaAMitad = (error: unknown) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: 't1' },
          { type: 'text-delta', id: 't1', delta: 'Hola, ' },
          { type: 'error', error },
        ],
      }),
    }),
  });

describe('POST /asistente', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('preguntar responde con el texto del modelo', async () => {
    app = await crearApp(crearModeloMock());
    const res = await request(app.getHttpServer())
      .post('/asistente/preguntar')
      .send({ pregunta: '¿Tienen polerones?' })
      .expect(200);
    expect(res.body.respuesta).toContain('¿Tienen polerones?');
    expect(res.body.uso.salida).toBeGreaterThan(0);
  });

  it('rechaza una pregunta vacía con 400', async () => {
    app = await crearApp(crearModeloMock());
    await request(app.getHttpServer())
      .post('/asistente/preguntar')
      .send({ pregunta: '   ' })
      .expect(400);
  });

  it('stream entrega el texto completo', async () => {
    app = await crearApp(crearModeloMock());
    const res = await request(app.getHttpServer())
      .post('/asistente/stream')
      .send({ pregunta: 'hola' })
      .expect(200)
      .expect('content-type', /text\/plain/);
    expect(res.text).toContain('«hola»');
  });

  it('una API key inválida responde 502 con un mensaje claro', async () => {
    app = await crearApp(
      new MockLanguageModelV4({
        doGenerate: async () => {
          throw keyInvalida();
        },
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/asistente/preguntar')
      .send({ pregunta: 'hola' })
      .expect(502);
    expect(res.body.message).toMatch(/API key/);
  });

  it('en streaming, un error antes del primer texto también responde 502', async () => {
    app = await crearApp(
      new MockLanguageModelV4({
        doStream: async () => {
          throw keyInvalida();
        },
      }),
    );
    await request(app.getHttpServer())
      .post('/asistente/stream')
      .send({ pregunta: 'hola' })
      .expect(502);
  });
});

// El stream tiene que dar el mismo código y mensaje que /preguntar ante el mismo error.
describe('Errores del proveedor en streaming', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  const casos = [
    { status: 429, mensaje: /limitando las solicitudes/ },
    { status: 504, mensaje: /tardó demasiado/ },
  ];

  it.each(casos)('preguntar: un $status del proveedor responde $status', async ({ status, mensaje }) => {
    app = await crearApp(
      new MockLanguageModelV4({
        doGenerate: async () => {
          throw errorDelProveedor(status);
        },
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/asistente/preguntar')
      .send({ pregunta: 'hola' })
      .expect(status);
    expect(res.body.message).toMatch(mensaje);
  });

  it.each(casos)('stream: un $status antes del primer texto responde $status', async ({ status, mensaje }) => {
    app = await crearApp(
      new MockLanguageModelV4({
        doStream: async () => {
          throw errorDelProveedor(status);
        },
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/asistente/stream')
      .send({ pregunta: 'hola' })
      .expect(status);
    expect(res.body).toMatchObject({ statusCode: status, message: expect.stringMatching(mensaje) });
  });

  it.each(casos)('stream: un $status a mitad del texto llega como último fragmento', async ({ status, mensaje }) => {
    app = await crearApp(fallaAMitad(errorDelProveedor(status)));
    const res = await request(app.getHttpServer())
      .post('/asistente/stream')
      .send({ pregunta: 'hola' })
      .expect(200); // el status ya había salido con el primer texto
    expect(res.text.startsWith('Hola, ')).toBe(true);
    const ultimaLinea = res.text.trimEnd().split('\n').at(-1);
    expect(ultimaLinea).toMatch(new RegExp(`^\\[error ${status}\\] `));
    expect(ultimaLinea).toMatch(mensaje);
  });
});

describe('Timeouts del proveedor', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('si el modelo no responde a tiempo, la API responde 504 (no un 500 genérico)', async () => {
    app = await crearApp(
      new MockLanguageModelV4({
        doGenerate: async () => {
          throw new DOMException('The operation timed out.', 'TimeoutError');
        },
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/asistente/preguntar')
      .send({ pregunta: 'hola' })
      .expect(504);
    expect(res.body.message).toMatch(/tardó demasiado/);
  });
});

describe('Validación de entradas', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('umbrales inválidos responden 400', async () => {
    app = await crearApp(crearModeloMock());
    const http = request(app.getHttpServer());
    await http.get('/productos/stock-bajo?umbral=abc').expect(400);
    await http.get('/productos/stock-bajo?umbral=-1').expect(400);
    await http.get('/productos/stock-bajo?umbral=3').expect(200);
  });

  it('un umbral vacío usa el valor por defecto, no 0', async () => {
    app = await crearApp(crearModeloMock());
    const http = request(app.getHttpServer());
    const sinUmbral = await http.get('/productos/stock-bajo').expect(200);
    const vacio = await http.get('/productos/stock-bajo?umbral=').expect(200);
    expect(vacio.body).toEqual(sinUmbral.body);
    // Con 0 vendría solo POL-BLA-M; con 5 también POL-NEG-M (stock 3).
    expect(vacio.body.map((p: { sku: string }) => p.sku)).toContain('POL-NEG-M');
  });
});
