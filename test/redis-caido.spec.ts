import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Un puerto sin Redis. Va antes de importar la app: ConfigModule lee el entorno al importarse.
vi.hoisted(() => {
  process.env.REDIS_URL = 'redis://localhost:6399';
});

import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { ProcesadorNotificaciones } from '../src/postventa/procesador-notificaciones';
import { ProcesadorVectorizacion } from '../src/productos/procesador-vectorizacion';
import { ProductosVectorizacion } from '../src/productos/productos-vectorizacion.service';
import { ProcesadorTareas } from '../src/tareas/procesador-tareas';
import { CLAVE_EQUIPO } from './helpers';

describe('Con Redis caído', () => {
  let app: INestApplication;

  beforeAll(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // BullMQ imprime cada ECONNREFUSED
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await configurarApp(app, { shutdownHooks: false }); // la misma configuración que main.ts
    await app.init();
  });

  afterAll(async () => {
    // Sin conexión, worker.close() espera a que Redis aparezca: se cierran a la fuerza.
    await app.get(ProcesadorTareas).worker.close(true);
    await app.get(ProcesadorVectorizacion).worker.close(true);
    await app.get(ProcesadorNotificaciones).worker.close(true);
    await app.close();
    vi.restoreAllMocks();
  });

  it('crear una tarea responde 503 en segundos, no se queda colgado', async () => {
    const inicio = Date.now();
    const res = await request(app.getHttpServer()).post('/asistente/tareas').send({ pregunta: 'hola' }).expect(503);
    expect(res.body.message).toMatch(/Redis no responde/);
    expect(Date.now() - inicio).toBeLessThan(4_000);
  });

  it('editar un producto responde y la vectorización no queda esperando', async () => {
    const aviso = vi.spyOn(app.get(ProductosVectorizacion)['logger'], 'warn');
    await request(app.getHttpServer())
      .patch('/productos/POL-NEG-M')
      .set('x-staff-key', CLAVE_EQUIPO)
      .send({ descripcion: `Polera de algodón, edición ${Date.now()}.` }) // otro texto: dispara el evento
      .expect(200);
    // El evento intenta encolar en segundo plano: falla a los 2 s y lo deja anotado.
    await vi.waitFor(() => expect(aviso).toHaveBeenCalledWith(expect.stringContaining('POL-NEG-M')), {
      timeout: 4_000,
      interval: 100,
    });
  });
});
