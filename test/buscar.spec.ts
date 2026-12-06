import type { INestApplication } from '@nestjs/common';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { ProductosService } from '../src/productos/productos.service';
import { crearApp, texto } from './helpers';

describe('ProductosService (Postgres)', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('filtrar aplica todos los filtros y ordena por precio', async () => {
    ({ app } = await crearApp());
    const productos = app.get(ProductosService);
    const resultado = await productos.filtrar({
      categoria: 'poleron',
      precioMaxClp: 30000,
      soloConStock: true,
    });
    expect(resultado.length).toBeGreaterThan(0);
    expect(resultado.every((p) => p.categoria === 'poleron' && p.precioClp <= 30000 && p.stock > 0)).toBe(true);
    const precios = resultado.map((p) => p.precioClp);
    expect(precios).toEqual([...precios].sort((a, b) => a - b));
    expect(resultado.map((p) => p.sku)).toContain('PLN-GRI-L');
  });

  it('soloConStock deja fuera lo agotado', async () => {
    ({ app } = await crearApp());
    const productos = app.get(ProductosService);
    const conStock = await productos.filtrar({ color: 'blanco', talla: 'M', soloConStock: true });
    const todos = await productos.filtrar({ color: 'blanco', talla: 'M', soloConStock: false });
    expect(conStock.map((p) => p.sku)).not.toContain('POL-BLA-M'); // stock 0
    expect(todos.map((p) => p.sku)).toContain('POL-BLA-M');
    expect(conStock.every((p) => p.stock > 0)).toBe(true);
  });

  it('buscar entiende plurales, femenino y tallas como palabra exacta', async () => {
    ({ app } = await crearApp());
    const productos = app.get(ProductosService);
    const skus = async (texto: string) => (await productos.buscar(texto)).map((p) => p.sku);

    expect(await skus('polerones grises')).toEqual(expect.arrayContaining(['PLN-GRI-L', 'PLN-GRI-XL']));
    expect(await skus('poleras negras talla m')).toContain('POL-NEG-M');
    expect(await skus('canguro l')).toEqual(['PLN-GRI-L']); // "l" es la talla, no cualquier "l"
    expect(await skus('100%')).toEqual([]); // % se busca literal, no como comodín
  });

  it('buscar ignora tildes y exige todas las palabras', async () => {
    ({ app } = await crearApp());
    const productos = app.get(ProductosService);
    expect((await productos.buscar('canguro gris')).map((p) => p.sku)).toEqual(['PLN-GRI-L', 'PLN-GRI-XL']);
    expect((await productos.buscar('poleron gris')).map((p) => p.sku)).toContain('ZIP-GRI-M');
    expect((await productos.buscar('basica blanco')).map((p) => p.sku)).toEqual(['POL-BLA-M', 'POL-BLA-S']);
  });

  it('buscar no mezcla polera con polerón: compara palabras completas', async () => {
    ({ app } = await crearApp());
    const productos = app.get(ProductosService);
    const resumen = async (texto: string) => {
      const encontrados = await productos.buscar(texto);
      return { categorias: [...new Set(encontrados.map((p) => p.categoria))], total: encontrados.length };
    };
    const poleras = { categorias: ['polera'], total: (await productos.filtrar({ categoria: 'polera' })).length };
    const polerones = { categorias: ['poleron'], total: (await productos.filtrar({ categoria: 'poleron' })).length };

    for (const texto of ['polera', 'poleras', 'Poleras']) expect(await resumen(texto)).toEqual(poleras);
    for (const texto of ['polerón', 'polerones', 'poleron', 'Poleron']) expect(await resumen(texto)).toEqual(polerones);
    const negras = await productos.buscar('poleras negras');
    expect(negras.map((p) => p.sku)).toEqual(expect.arrayContaining(['POL-NEG-L', 'POL-NEG-M']));
    expect(negras.every((p) => p.categoria === 'polera' && p.color === 'negro')).toBe(true);
  });

  it('ajustarStock no permite dejar el stock negativo, ni con ajustes simultáneos', async () => {
    ({ app } = await crearApp());
    const productos = app.get(ProductosService);
    // POL-NEG-M tiene 3: tres restas de 2 al mismo tiempo, solo una puede pasar.
    const intentos = await Promise.allSettled(
      [1, 2, 3].map(() => productos.ajustarStock('POL-NEG-M', -2, 'venta en tienda')),
    );
    expect(intentos.filter((i) => i.status === 'fulfilled')).toHaveLength(1);
    expect((await productos.porSku('POL-NEG-M')).stock).toBe(1);
  });
});

describe('POST /asistente/buscar', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('usa los filtros que entiende el modelo para buscar en el catálogo', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: texto('{"categoria":"poleron","color":"gris","soloConStock":true}'),
      }),
    });
    app = t.app;
    const res = await t.http
      .post('/asistente/buscar')
      .send({ pregunta: '¿tienen polerones plomo?' })
      .expect(200);

    expect(res.body.entendido).toBe(true);
    expect(res.body.filtros).toEqual({ categoria: 'poleron', color: 'gris', soloConStock: true });
    expect(res.body.productos.map((p: { sku: string }) => p.sku)).toEqual(
      expect.arrayContaining(['PLN-GRI-L', 'PLN-GRI-XL']),
    );
    expect(res.body.productos.every((p: { color: string }) => p.color === 'gris')).toBe(true);
  });

  it('el schema que recibe el modelo solo tiene los colores del catálogo', async () => {
    const modelo = new MockLanguageModelV4({ doGenerate: texto('{"soloConStock":true}') });
    const t = await crearApp({ modelo });
    app = t.app;
    await t.http.post('/asistente/buscar').send({ pregunta: 'hola' }).expect(200);

    const schema = JSON.stringify(modelo.doGenerateCalls[0].responseFormat);
    expect(schema).toContain('"enum":["azul","beige","blanco","burdeo","gris","negro","verde"]');
  });

  it('si el modelo no logra cumplir el formato, responde 200 con un plan B', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({ doGenerate: [texto('???'), texto('???')] }),
    });
    app = t.app;
    const res = await t.http.post('/asistente/buscar').send({ pregunta: 'algo raro' }).expect(200);
    expect(res.body).toMatchObject({ entendido: false, productos: [] });
    expect(res.body.sugerencia).toBeTruthy();
  });
});
