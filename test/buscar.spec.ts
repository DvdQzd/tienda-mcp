import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { LanguageModelV4GenerateResult } from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { LLM_MODEL } from '../src/llm/llm.constants';
import { ProductosService } from '../src/productos/productos.service';

const respuesta = (text: string): LanguageModelV4GenerateResult => ({
  content: [{ type: 'text', text }],
  finishReason: { unified: 'stop', raw: undefined },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
  warnings: [],
});

async function crearApp(modelo: MockLanguageModelV4): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(LLM_MODEL)
    .useValue(modelo)
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}

describe('ProductosService.filtrar', () => {
  const productos = new ProductosService();

  it('aplica todos los filtros y ordena por precio', () => {
    const resultado = productos.filtrar({ categoria: 'poleron', precioMaxClp: 30000, soloConStock: true });
    expect(resultado.map((p) => p.sku)).toEqual(['PLN-GRI-L', 'PLN-GRI-XL', 'PLN-AZU-M']);
  });

  it('soloConStock deja fuera lo agotado', () => {
    expect(productos.filtrar({ color: 'blanco', talla: 'M', soloConStock: true })).toEqual([]);
    expect(productos.filtrar({ color: 'blanco', talla: 'M', soloConStock: false })).toHaveLength(1);
  });
});

describe('ProductosService.buscar', () => {
  const productos = new ProductosService();
  const skus = (texto: string) => productos.buscar(texto).map((p) => p.sku);

  it('entiende plurales, femenino y tallas como palabra exacta', () => {
    expect(skus('polerones grises')).toEqual(['PLN-GRI-L', 'PLN-GRI-XL']);
    expect(skus('poleras negras talla m')).toContain('POL-NEG-M');
    expect(skus('canguro l')).toEqual(['PLN-GRI-L']); // "l" es la talla, no cualquier "l"
  });

  it('polera y polerón no se mezclan: compara palabras completas', () => {
    const poleras = ['POL-NEG-M', 'POL-NEG-L', 'POL-BLA-M', 'POL-BLA-S'];
    const polerones = ['PLN-GRI-L', 'PLN-GRI-XL', 'PLN-AZU-M'];
    for (const texto of ['polera', 'poleras', 'Poleras']) expect(skus(texto)).toEqual(poleras);
    for (const texto of ['polerón', 'polerones', 'poleron', 'Poleron']) expect(skus(texto)).toEqual(polerones);
    expect(skus('poleras negras')).toEqual(['POL-NEG-M', 'POL-NEG-L']);
  });
});

describe('POST /asistente/buscar', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('usa los filtros que entiende el modelo para buscar en el catálogo', async () => {
    app = await crearApp(
      new MockLanguageModelV4({
        doGenerate: respuesta('{"categoria":"poleron","color":"gris","soloConStock":true}'),
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/asistente/buscar')
      .send({ pregunta: '¿tienen polerones plomo?' })
      .expect(200);

    expect(res.body.entendido).toBe(true);
    expect(res.body.filtros).toEqual({ categoria: 'poleron', color: 'gris', soloConStock: true });
    expect(res.body.productos.map((p: { sku: string }) => p.sku)).toEqual(['PLN-GRI-L', 'PLN-GRI-XL']);
  });

  it('el schema que recibe el modelo solo tiene los colores del catálogo', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: respuesta('{"soloConStock":true}') });
    app = await crearApp(modelo);
    await request(app.getHttpServer()).post('/asistente/buscar').send({ pregunta: 'hola' }).expect(200);

    const schema = JSON.stringify(modelo.doGenerateCalls[0].responseFormat);
    expect(schema).toContain('"enum":["negro","blanco","gris","azul"]');
  });

  it('si el modelo no logra cumplir el formato, responde 200 con un plan B', async () => {
    app = await crearApp(
      new MockLanguageModelV4({ doGenerate: [respuesta('???'), respuesta('???')] }),
    );
    const res = await request(app.getHttpServer())
      .post('/asistente/buscar')
      .send({ pregunta: 'algo raro' })
      .expect(200);

    expect(res.body).toMatchObject({ entendido: false, productos: [] });
    expect(res.body.sugerencia).toBeTruthy();
  });
});
