import type { INestApplication } from '@nestjs/common';
import { MockEmbeddingModelV4, MockLanguageModelV4 } from 'ai/test';
import { DataSource } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmbeddingsService } from '../src/llm/embeddings.service';
import { vectorizar } from '../src/llm/embeddings-mock';
import {
  hashTexto,
  textoParaEmbedding,
} from '../src/productos/productos-vectorizacion.service';
import { ProductosService } from '../src/productos/productos.service';
import { CLAVE_EQUIPO, crearApp, llamar, texto } from './helpers';

const nombresDeTools = (modelo: MockLanguageModelV4, llamada = 0) =>
  (modelo.doGenerateCalls[llamada].tools ?? []).map((t) => (t.type === 'function' ? t.name : t.id));

describe('Memoria de conversación', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('la segunda pregunta llega al modelo con la conversación anterior', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [
        llamar('buscar_productos', { texto: 'polerón gris' }),
        texto('Tenemos el polerón canguro gris.'),
        texto('En talla L quedan 2.'),
      ],
    });
    const t = await crearApp({ modelo });
    app = t.app;

    const primera = await t.http.post('/asistente/chat').send({ pregunta: '¿Tienen polerones grises?' }).expect(200);
    const { conversacionId } = primera.body;
    expect(conversacionId).toMatch(/^[0-9a-f-]{36}$/);

    await t.http.post('/asistente/chat').send({ pregunta: '¿Y en talla L?', conversacionId }).expect(200);

    const prompt = modelo.doGenerateCalls.at(-1)!.prompt;
    const enTexto = JSON.stringify(prompt);
    expect(enTexto).toContain('¿Tienen polerones grises?');
    expect(enTexto).toContain('Tenemos el polerón canguro gris.');
    expect(enTexto).toContain('¿Y en talla L?');
    // El resultado de la herramienta del turno anterior viaja compactado, no completo.
    expect(enTexto).toContain('omitido para ahorrar tokens');
    expect(enTexto).not.toContain('PLN-GRI-XL');
  });

  it('una conversación que no existe responde 404', async () => {
    const t = await crearApp();
    app = t.app;
    await t.http
      .post('/asistente/chat')
      .send({ pregunta: 'hola', conversacionId: '00000000-0000-4000-8000-000000000000' })
      .expect(404);
  });
});

describe('Control de costos', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('cada llamada suma sus tokens al día', async () => {
    const t = await crearApp({ modelo: new MockLanguageModelV4({ doGenerate: texto('Hola') }) });
    app = t.app;
    await t.http.post('/asistente/chat').send({ pregunta: 'hola' }).expect(200);
    const [fila] = await app.get(DataSource).query('SELECT tokens_entrada, tokens_salida FROM uso_diario');
    expect(Number(fila.tokens_entrada)).toBe(10);
    expect(Number(fila.tokens_salida)).toBe(5);
  });

  it('con el presupuesto agotado responde 429 sin llamar al modelo', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: texto('Hola') });
    const t = await crearApp({ modelo });
    app = t.app;
    await app
      .get(DataSource)
      .query(`INSERT INTO uso_diario (fecha, tokens_entrada, tokens_salida) VALUES (current_date, 999990, 10)`);

    const res = await t.http.post('/asistente/chat').send({ pregunta: 'hola' }).expect(429);
    expect(res.body.message).toMatch(/presupuesto diario/);
    expect(modelo.doGenerateCalls).toHaveLength(0);
    await t.http.post('/asistente/tareas').send({ pregunta: 'hola' }).expect(429);
  });
});

describe('Tareas en segundo plano', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  async function esperarTarea(http: Awaited<ReturnType<typeof crearApp>>['http'], id: string) {
    let estado: { body: { estado: string } } = { body: { estado: 'waiting' } };
    await vi.waitFor(
      async () => {
        estado = await http.get(`/asistente/tareas/${id}`).expect(200);
        expect(['completed', 'failed']).toContain(estado.body.estado);
      },
      { timeout: 5_000, interval: 50 },
    );
    return estado.body as Record<string, unknown>;
  }

  it('responde 202 al tiro y el resultado queda disponible después', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: [llamar('productos_stock_bajo', { umbral: 2 }), texto('Hay 6 productos por reponer.')],
      }),
    });
    app = t.app;

    const res = await t.http.post('/asistente/tareas').send({ pregunta: 'Revisa el stock bajo' }).expect(202);
    expect(res.body).toMatchObject({ estado: 'waiting' });

    const tarea = await esperarTarea(t.http, res.body.id);
    expect(tarea.estado).toBe('completed');
    expect(tarea.resultado).toMatchObject({ texto: 'Hay 6 productos por reponer.', completa: true });
    expect(tarea.pasos).toEqual([expect.objectContaining({ herramienta: 'productos_stock_bajo', ok: true })]);
  });

  it('el permiso de escritura se decide al encolar', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: texto('ok') });
    const t = await crearApp({ modelo });
    app = t.app;

    const cliente = await t.http.post('/asistente/tareas').send({ pregunta: 'a' }).expect(202);
    await esperarTarea(t.http, cliente.body.id);
    const equipo = await t.http
      .post('/asistente/tareas')
      .set('x-staff-key', CLAVE_EQUIPO)
      .send({ pregunta: 'b' })
      .expect(202);
    await esperarTarea(t.http, equipo.body.id);

    expect(nombresDeTools(modelo, 0)).not.toContain('ajustar_stock');
    expect(nombresDeTools(modelo, 1)).toContain('ajustar_stock');
  });

  it('si el modelo falla, la tarea queda fallida con el motivo', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: async () => {
          throw new Error('se cayó todo');
        },
      }),
    });
    app = t.app;
    const res = await t.http.post('/asistente/tareas').send({ pregunta: 'hola' }).expect(202);
    const tarea = await esperarTarea(t.http, res.body.id);
    expect(tarea).toMatchObject({ estado: 'failed', error: expect.stringContaining('se cayó todo') });
  });
});

describe('Vectorización por cola', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('varias ediciones seguidas terminan con el vector del último texto', async () => {
    ({ app } = await crearApp({ vectorizarProductos: true }));
    const productos = app.get(ProductosService);
    for (const n of [1, 2, 3]) {
      await productos.actualizar('LIN-BEI-M', { descripcion: `Versión ${n} de la descripción del lino.` });
    }
    const final = await productos.porSku('LIN-BEI-M');
    const esperado = hashTexto(textoParaEmbedding(final), app.get(EmbeddingsService).idModelo);

    await vi.waitFor(
      async () => {
        const [fila] = await app
          .get(DataSource)
          .query(`SELECT embedding IS NOT NULL AS tiene, embedding_hash AS hash FROM productos WHERE sku = 'LIN-BEI-M'`);
        expect(fila).toEqual({ tiene: true, hash: esperado });
      },
      { timeout: 5_000, interval: 50 },
    );
  });

  it('si el proveedor falla, el job se reintenta y termina vectorizando', async () => {
    let fallasPendientes = 0;
    const embeddings = new MockEmbeddingModelV4({
      provider: 'mock',
      modelId: 'bolsa-de-palabras-v2',
      maxEmbeddingsPerCall: 100,
      doEmbed: async ({ values }) => {
        if (fallasPendientes > 0) {
          fallasPendientes -= 1;
          throw new Error('timeout del proveedor');
        }
        return { embeddings: values.map(vectorizar), warnings: [] };
      },
    });
    ({ app } = await crearApp({ embeddings, vectorizarProductos: true }));

    fallasPendientes = 1; // el primer intento del job falla; el reintento (a los 2 s) funciona
    await app.get(ProductosService).actualizar('ZIP-GRI-M', { descripcion: 'Polerón con cierre para el viento.' });

    await vi.waitFor(
      async () => {
        const [fila] = await app
          .get(DataSource)
          .query(`SELECT embedding IS NOT NULL AS tiene FROM productos WHERE sku = 'ZIP-GRI-M'`);
        expect(fila.tiene).toBe(true);
      },
      { timeout: 8_000, interval: 100 },
    );
    expect(fallasPendientes).toBe(0);
  }, 15_000);
});
