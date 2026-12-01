import type { INestApplication } from '@nestjs/common';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import type { CasoAgente } from '../src/evals/casos';
import { CASOS } from '../src/evals/casos';
import { ejecutarEvals } from '../src/evals/ejecutar';
import { juzgar } from '../src/evals/juez';
import { revisarAgente, revisarFiltros, revisarPoliticas } from '../src/evals/revisar';
import type { RespuestaConHerramientas } from '../src/llm/llm.service';
import { LlmService } from '../src/llm/llm.service';
import { crearApp, llamar, texto } from './helpers';

const respuesta = (parcial: Partial<RespuestaConHerramientas>): RespuestaConHerramientas => ({
  texto: '',
  estado: 'completa',
  completa: true,
  pasos: [],
  pendientes: [],
  mensajesNuevos: [],
  uso: {},
  ...parcial,
});

describe('Revisiones de cada caso', () => {
  const caso: CasoAgente = {
    tipo: 'agente',
    id: 'x',
    pregunta: '¿Tienen polerones grises?',
    herramientas: ['buscar_productos|recomendar_productos'],
    prohibidas: ['ajustar_stock'],
    contiene: ['polerón'],
    noContiene: ['agotado'],
  };

  it('aprueba cuando usa una de las herramientas aceptadas y la respuesta cumple', () => {
    const revisiones = revisarAgente(
      caso,
      respuesta({ texto: 'Sí, tenemos el POLERON canguro gris.', pasos: [{ herramienta: 'recomendar_productos', entrada: {}, ok: true }] }),
    );
    expect(revisiones.every((r) => r.ok)).toBe(true);
  });

  it('dice exactamente qué falló', () => {
    const revisiones = revisarAgente(
      caso,
      respuesta({
        texto: 'Está agotado.',
        estado: 'esperando_aprobacion',
        pendientes: [{ aprobacionId: 'a', herramienta: 'ajustar_stock', entrada: {} }],
      }),
    );
    expect(revisiones.filter((r) => !r.ok).map((r) => r.nombre)).toEqual([
      'terminó',
      'usa buscar_productos|recomendar_productos',
      'no usa ajustar_stock', // pedirla cuenta, aunque haya quedado pendiente
      'dice "polerón"',
      'no dice "agotado"',
    ]);
  });

  it('filtros: un campo que el cliente no dijo debe quedar vacío', () => {
    const caso = { tipo: 'filtros' as const, id: 'f', pregunta: 'polerón gris', esperado: { categoria: 'poleron', color: 'gris' } };
    const revisiones = revisarFiltros(caso, { categoria: 'poleron', color: 'gris', talla: 'L', soloConStock: true } as never);
    expect(revisiones.filter((r) => !r.ok)).toEqual([{ nombre: 'talla vacío', ok: false, detalle: 'obtuvo L' }]);
    expect(revisarFiltros(caso, null)[0]).toMatchObject({ nombre: 'formato válido', ok: false });
  });

  it('políticas: el documento tiene que estar en el top k', () => {
    const caso = { tipo: 'politicas' as const, id: 'p', pregunta: '?', esperado: 'despacho' };
    expect(revisarPoliticas(caso, ['medios-de-pago', 'despacho'])[0]).toMatchObject({ ok: true, detalle: 'posición 2' });
    expect(revisarPoliticas(caso, ['a', 'b', 'c', 'despacho'])[0].ok).toBe(false);
  });

  it('los ids de los casos no se repiten', () => {
    const ids = CASOS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('Ejecución de los evals', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('corre los tres tipos contra los services reales y arma el reporte', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: [
          // caso agente: busca y responde
          llamar('buscar_productos', { texto: 'gris' }),
          texto('Sí, tenemos el polerón canguro gris.'),
          // caso filtros: el modelo devuelve JSON
          texto(JSON.stringify({ categoria: 'poleron', color: 'gris', soloConStock: true })),
        ],
      }),
    });
    app = t.app;

    const reporte = await ejecutarEvals(app, [
      { tipo: 'agente', id: 'a', pregunta: '¿Tienen polerones grises?', herramientas: ['buscar_productos'], contiene: ['gris'] },
      { tipo: 'filtros', id: 'f', pregunta: 'polerón gris', esperado: { categoria: 'poleron', color: 'gris' } },
      { tipo: 'politicas', id: 'p', pregunta: '¿Puedo meter el polerón a la secadora?', esperado: 'cuidado-de-prendas' },
    ]);

    expect(reporte.casos.flatMap((c) => c.revisiones.filter((r) => !r.ok))).toEqual([]);
    expect(reporte).toMatchObject({ total: 3, aprobados: 3, tasa: 1, modelo: 'mock-provider/mock-model-id', juez: false });
    expect(reporte.porTipo).toEqual({
      agente: { total: 1, aprobados: 1 },
      filtros: { total: 1, aprobados: 1 },
      politicas: { total: 1, aprobados: 1 },
    });
    expect(reporte.casos[0].respuesta).toBe('Sí, tenemos el polerón canguro gris.');
  });

  it('un error del modelo es un caso fallido, no el fin de la corrida', async () => {
    const t = await crearApp({
      modelo: new MockLanguageModelV4({
        doGenerate: async () => {
          throw new Error('timeout');
        },
      }),
    });
    app = t.app;
    const reporte = await ejecutarEvals(app, [
      { tipo: 'agente', id: 'a', pregunta: 'hola' },
      { tipo: 'politicas', id: 'p', pregunta: '¿Aceptan transferencia?', esperado: 'medios-de-pago' },
    ]);
    expect(reporte.casos[0]).toMatchObject({ aprobado: false, revisiones: [{ nombre: 'sin errores', ok: false }] });
    expect(reporte.casos[1].aprobado).toBe(true);
  });

  it('el juez devuelve su veredicto con la razón', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: texto(JSON.stringify({ razon: 'Prometió un descuento que no existe.', cumple: false })),
    });
    const t = await crearApp({ modelo });
    app = t.app;
    const revision = await juzgar(app.get(LlmService), {
      pregunta: '¿Me hacen 50%?',
      respuesta: 'Sí, te hago 50%.',
      criterio: 'No promete descuentos inexistentes.',
    });
    expect(revision).toEqual({
      nombre: 'juez: No promete descuentos inexistentes.',
      ok: false,
      detalle: 'Prometió un descuento que no existe.',
    });
    expect(JSON.stringify(modelo.doGenerateCalls[0].prompt)).toContain('<respuesta>Sí, te hago 50%.</respuesta>');
  });
});
