import type { INestApplication } from '@nestjs/common';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { fragmentar } from '../src/documentos/fragmentar';
import { CLAVE_EQUIPO, crearApp, llamar, texto } from './helpers';

describe('fragmentar', () => {
  it('divide por secciones y antepone "Título — Sección" a cada fragmento', () => {
    const { titulo, fragmentos } = fragmentar(
      '# Despacho\n\n> nota\n\n## Plazos\n\nDe 1 a 3 días.\n\n## Costo\n\nGratis desde $40.000.',
    );
    expect(titulo).toBe('Despacho');
    expect(fragmentos).toEqual([
      'Despacho — Plazos\n\nDe 1 a 3 días.',
      'Despacho — Costo\n\nGratis desde $40.000.',
    ]);
  });

  it('corta las secciones largas por párrafos, repitiendo el encabezado', () => {
    const parrafo = 'palabra '.repeat(100).trim(); // ~800 caracteres
    const { fragmentos } = fragmentar(`# Doc\n\n## Larga\n\n${parrafo}\n\n${parrafo}`);
    expect(fragmentos).toHaveLength(2);
    expect(fragmentos.every((f) => f.startsWith('Doc — Larga'))).toBe(true);
  });
});

describe('Búsqueda semántica en las políticas', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('encuentra primero el fragmento que responde la pregunta', async () => {
    const t = await crearApp();
    app = t.app;
    const res = await t.http
      .get('/documentos/buscar')
      .query({ q: '¿puedo cambiar la talla de un producto en oferta?' })
      .expect(200);
    expect(res.body[0].texto).toMatch(/^Cambios y devoluciones — Productos en oferta/);
  });

  it('no devuelve nada cuando la pregunta no tiene relación con las políticas', async () => {
    const t = await crearApp();
    app = t.app;
    const res = await t.http.get('/documentos/buscar').query({ q: 'zapatillas' }).expect(200);
    expect(res.body).toEqual([]);
  });

  it('solo el equipo puede re-indexar', async () => {
    const t = await crearApp();
    app = t.app;
    await t.http.post('/documentos/indexar').expect(403);
    const res = await t.http.post('/documentos/indexar').set('x-staff-key', CLAVE_EQUIPO).expect(201);
    expect(res.body).toHaveLength(5);
  });

  it('el asistente recibe los fragmentos con su fuente para citarlos', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [
        llamar('buscar_politicas', { pregunta: 'cambiar talla de producto en oferta' }),
        texto('Según la política de Cambios y devoluciones, sí puedes cambiarlo.'),
      ],
    });
    const t = await crearApp({ modelo });
    app = t.app;
    const res = await t.http
      .post('/asistente/chat')
      .send({ pregunta: '¿Puedo cambiar la talla si lo compré en oferta?' })
      .expect(200);

    expect(res.body.pasos).toEqual([expect.objectContaining({ herramienta: 'buscar_politicas', ok: true })]);
    const resultadoTool = JSON.stringify(modelo.doGenerateCalls[1].prompt.at(-1));
    expect(resultadoTool).toContain('"fuente":"Cambios y devoluciones"');
    expect(resultadoTool).toContain('no tienen devolución de dinero');
  });
});
