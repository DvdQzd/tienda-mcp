import type { INestApplication } from '@nestjs/common';
import { MockEmbeddingModelV4 } from 'ai/test';
import { DataSource } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { vectorizar } from '../src/llm/embeddings-mock';
import {
  ProductosVectorizacion,
  textoParaEmbedding,
} from '../src/productos/productos-vectorizacion.service';
import { ProductosService } from '../src/productos/productos.service';
import { CLAVE_EQUIPO, crearApp } from './helpers';

// Mismo modelo que el mock por defecto, pero contando llamadas y con fallas a pedido.
function embeddingsEspia({ fallarEnLlamada }: { fallarEnLlamada?: number } = {}) {
  let llamadas = 0;
  return new MockEmbeddingModelV4({
    provider: 'mock',
    modelId: 'bolsa-de-palabras-v2',
    maxEmbeddingsPerCall: 100,
    doEmbed: async ({ values }) => {
      llamadas += 1;
      if (llamadas === fallarEnLlamada) throw new Error('el proveedor se cayó');
      return { embeddings: values.map(vectorizar), warnings: [] };
    },
  });
}

const leer = (app: INestApplication, sku: string) =>
  app
    .get(DataSource)
    .query('SELECT embedding IS NOT NULL AS tiene, embedding_hash AS hash FROM productos WHERE sku = $1', [sku])
    .then((filas: { tiene: boolean; hash: string | null }[]) => filas[0]);

describe('Qué se vectoriza', () => {
  it('el texto describe el producto y deja fuera precio, stock y talla', () => {
    const texto = textoParaEmbedding({
      nombre: 'Polerón polar',
      categoria: 'poleron',
      color: 'azul',
      descripcion: 'Abriga sin abultar.',
    });
    expect(texto).toBe('Polerón polar (poleron, color azul). Abriga sin abultar.');
  });
});

describe('Backfill', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('vectoriza todo por lotes y una segunda corrida no hace nada', async () => {
    const embeddings = embeddingsEspia();
    ({ app } = await crearApp({ embeddings }));
    const vectorizacion = app.get(ProductosVectorizacion);
    const llamadasPorIndexarPoliticas = embeddings.doEmbedCalls.length;

    const antes = await vectorizacion.estado();
    expect(antes.pendientes).toBe(antes.total);

    const r = await vectorizacion.backfill({ tamanoLote: 20 });
    expect(r.procesados).toBe(antes.total);
    expect(r.lotes).toBe(Math.ceil(antes.total / 20));
    expect((await vectorizacion.estado()).pendientes).toBe(0);

    const llamadas = embeddings.doEmbedCalls.length;
    expect(await vectorizacion.backfill({ tamanoLote: 20 })).toMatchObject({ procesados: 0, lotes: 0 });
    expect(embeddings.doEmbedCalls.length).toBe(llamadas);
    expect(llamadas - llamadasPorIndexarPoliticas).toBe(r.lotes);
  });

  it('si se cae a la mitad, lo hecho queda y la siguiente corrida sigue desde ahí', async () => {
    // Llamadas 1 a 5: las políticas al crear la app. La 7 es el segundo lote del backfill.
    ({ app } = await crearApp({ embeddings: embeddingsEspia({ fallarEnLlamada: 7 }) }));
    const vectorizacion = app.get(ProductosVectorizacion);

    await expect(vectorizacion.backfill({ tamanoLote: 20 })).rejects.toThrow('el proveedor se cayó');
    const aMedias = await vectorizacion.estado();
    expect(aMedias.vectorizados).toBe(20);

    const r = await vectorizacion.backfill({ tamanoLote: 20 });
    expect(r.procesados).toBe(aMedias.pendientes);
    expect((await vectorizacion.estado()).pendientes).toBe(0);
  });

  it('las filas vectorizadas con otro modelo vuelven a quedar pendientes', async () => {
    ({ app } = await crearApp({ vectorizarProductos: true }));
    await app.get(DataSource).query(`UPDATE productos SET embedding_modelo = 'otro/modelo' WHERE sku LIKE 'LIN-%'`);
    const estado = await app.get(ProductosVectorizacion).estado();
    expect(estado.pendientes).toBe(6);
  });
});

describe('Sincronización al editar', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('cambiar el precio no vuelve a vectorizar', async () => {
    const embeddings = embeddingsEspia();
    ({ app } = await crearApp({ embeddings, vectorizarProductos: true }));
    const antes = await leer(app, 'LIN-BEI-M');
    const llamadas = embeddings.doEmbedCalls.length;

    await app.get(ProductosService).actualizar('LIN-BEI-M', { precioClp: 22990 });
    await new Promise((r) => setTimeout(r, 50));

    expect(await leer(app, 'LIN-BEI-M')).toEqual(antes);
    expect(embeddings.doEmbedCalls.length).toBe(llamadas);
  });

  it('cambiar la descripción borra el vector viejo al tiro y luego calcula uno nuevo', async () => {
    ({ app } = await crearApp({ vectorizarProductos: true }));
    const antes = await leer(app, 'LIN-BEI-M');

    await app.get(ProductosService).actualizar('LIN-BEI-M', {
      descripcion: 'Polera de lino para el calor del desierto de Atacama.',
    });

    await vi.waitFor(async () => {
      const despues = await leer(app, 'LIN-BEI-M');
      expect(despues.tiene).toBe(true);
      expect(despues.hash).not.toBe(antes.hash);
    });
  });

  it('un producto nuevo se vectoriza solo', async () => {
    const t = await crearApp({ vectorizarProductos: true });
    app = t.app;
    await t.http
      .post('/productos')
      .set('x-staff-key', CLAVE_EQUIPO)
      .send({
        sku: 'GOR-NEG-M',
        nombre: 'Polera con gorro',
        categoria: 'polera',
        talla: 'M',
        color: 'Negro',
        precioClp: 18990,
        descripcion: 'Polera liviana con gorro para el viento.',
      })
      .expect(201);
    await vi.waitFor(async () => expect((await leer(app, 'GOR-NEG-M')).tiene).toBe(true));
  });

  it('un PATCH de precio no toca la descripción, y sin clave no se puede editar', async () => {
    const t = await crearApp();
    app = t.app;
    await t.http.patch('/productos/PLN-GRI-L').send({ precioClp: 1 }).expect(403);
    const res = await t.http
      .patch('/productos/PLN-GRI-L')
      .set('x-staff-key', CLAVE_EQUIPO)
      .send({ precioClp: 27990 })
      .expect(200);
    expect(res.body).toMatchObject({ precioClp: 27990, descripcion: expect.stringContaining('capucha') });
    expect(res.body).not.toHaveProperty('embedding');
  });
});

describe('Búsqueda por significado', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('encuentra la línea que calza con la necesidad', async () => {
    ({ app } = await crearApp({ vectorizarProductos: true }));
    const [primera] = await app
      .get(ProductosVectorizacion)
      .buscar('un regalo para alguien que ama la montaña');
    expect(primera.nombre).toBe('Polera estampada Cordillera');
  });

  it('respeta los filtros exactos: talla y stock', async () => {
    ({ app } = await crearApp({ vectorizarProductos: true }));
    const lineas = await app
      .get(ProductosVectorizacion)
      .buscar('ropa fresca para la playa', { talla: 'M', soloConStock: true });
    const opciones = lineas.flatMap((l) => l.opciones);
    expect(opciones.length).toBeGreaterThan(0);
    expect(opciones.every((o) => o.talla === 'M' && o.stock > 0)).toBe(true);
  });

  it('no recomienda nada si no hay relación', async () => {
    ({ app } = await crearApp({ vectorizarProductos: true }));
    expect(await app.get(ProductosVectorizacion).buscar('zapatillas')).toEqual([]);
  });

  it('el estado se puede consultar por HTTP', async () => {
    const t = await crearApp({ vectorizarProductos: true });
    app = t.app;
    const res = await t.http.get('/productos/vectorizacion').expect(200);
    expect(res.body).toMatchObject({ modelo: 'mock/bolsa-de-palabras-v2', pendientes: 0 });
  });
});
