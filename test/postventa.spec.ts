import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { JwtTokenService } from '@rekog/mcp-nest-auth';
import { MockLanguageModelV4 } from 'ai/test';
import { DataSource } from 'typeorm';
import type { Queue } from 'bullmq';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLA_NOTIFICACIONES } from '../src/colas/colas.module';
import { PedidosSeed } from '../src/postventa/pedidos.seed';
import { PostventaService } from '../src/postventa/postventa.service';
import { ProcesadorNotificaciones } from '../src/postventa/procesador-notificaciones';
import { diasEntre, evaluarSolicitud, haceDias, hoyEnChile } from '../src/postventa/reglas';
import { CLAVE_EQUIPO, crearApp, llamar, texto } from './helpers';

const HOY = '2026-12-01';
const item = (sku: string, enOferta = false) => ({ sku, enOferta }) as never;
const entregado = (dias: number, items = [item('POL-NEG-M')]) => ({
  estado: 'entregado' as const,
  entregadoEn: haceDias(dias, HOY),
  items,
});

describe('Reglas de cambios y devoluciones', () => {
  const evaluar = (pedido: ReturnType<typeof entregado>, tipo: 'cambio' | 'devolucion', falla = false, skus = ['POL-NEG-M']) =>
    evaluarSolicitud({ pedido, tipo, skus, falla, hoy: HOY });

  it.each([
    ['devolución a los 10 días', entregado(10), 'devolucion', true],
    ['devolución a los 11 días', entregado(11), 'devolucion', false],
    ['cambio a los 30 días', entregado(30), 'cambio', true],
    ['cambio a los 31 días', entregado(31), 'cambio', false],
    ['devolución en oferta dentro de plazo', entregado(2, [item('POL-NEG-M', true)]), 'devolucion', false],
    ['cambio en oferta', entregado(2, [item('POL-NEG-M', true)]), 'cambio', true],
  ] as const)('%s', (_, pedido, tipo, permitido) => {
    expect(evaluar(pedido, tipo).permitido).toBe(permitido);
  });

  it('con falla corresponde siempre, aunque esté en oferta y fuera de plazo', () => {
    const resultado = evaluar(entregado(90, [item('POL-NEG-M', true)]), 'devolucion', true);
    expect(resultado).toMatchObject({ permitido: true });
    expect(resultado.condiciones).toContain('La tienda paga los despachos');
  });

  it('fuera de plazo de devolución pero dentro del de cambio, ofrece el cambio', () => {
    expect(evaluar(entregado(20), 'devolucion').condiciones).toEqual(['Todavía se puede pedir un cambio de talla o color']);
  });

  it('un pedido que no ha llegado o un SKU que no es del pedido no califican', () => {
    const enCamino = { estado: 'despachado' as const, entregadoEn: null, items: [item('POL-NEG-M')] };
    expect(evaluar(enCamino, 'cambio').razon).toMatch(/todavía no se entrega/);
    expect(evaluar(entregado(1), 'cambio', false, ['OTRO-SKU']).razon).toMatch(/OTRO-SKU/);
  });

  it('"hoy" es la fecha de Chile, no la del servidor', () => {
    // 1 de diciembre a las 02:00 UTC todavía es 30 de noviembre en Santiago.
    expect(hoyEnChile(new Date('2026-12-01T02:00:00Z'))).toBe('2026-11-30');
    expect(diasEntre('2026-11-25', '2026-12-01')).toBe(6);
  });
});

describe('Pedidos y solicitudes', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('un pedido solo se ve con el número y el correo correctos (sin importar mayúsculas)', async () => {
    const t = await crearApp();
    app = t.app;
    const postventa = app.get(PostventaService);
    expect(await postventa.buscarPedido('tm-1001', ' ANA@example.com ')).toMatchObject({ numero: 'TM-1001' });
    expect(await postventa.buscarPedido('TM-1001', 'otra@example.com')).toBeNull();
    expect(await postventa.buscarPedido('TM-9999', 'ana@example.com')).toBeNull();
  });

  it('crea la solicitud pendiente, no duplica y deja el correo en la bandeja de salida', async () => {
    const t = await crearApp();
    app = t.app;
    const postventa = app.get(PostventaService);
    const datos = { numero: 'TM-1001', email: 'ana@example.com', tipo: 'devolucion' as const, skus: ['POL-NEG-M'], motivo: 'no me gustó', falla: false };

    const primera = await postventa.solicitar(datos);
    expect(primera).toMatchObject({ creada: true, estado: 'pendiente', permitido: true });
    expect(await postventa.solicitar(datos)).toMatchObject({ creada: false, yaExiste: true, solicitudId: primera.solicitudId });

    const db = app.get(DataSource);
    await expect.poll(async () => (await db.query('SELECT * FROM notificaciones')).length, { timeout: 5_000 }).toBe(1);
    const [correo] = await db.query('SELECT * FROM notificaciones');
    expect(correo).toMatchObject({ email: 'ana@example.com', asunto: expect.stringContaining('TM-1001') });
  });

  it('si la política no lo permite, no crea nada y devuelve la razón', async () => {
    const t = await crearApp();
    app = t.app;
    const resultado = await app.get(PostventaService).solicitar({
      numero: 'TM-1002', email: 'bruno@example.com', tipo: 'devolucion', skus: ['PLN-AZU-M'], motivo: 'no me gustó', falla: false,
    });
    expect(resultado).toMatchObject({ creada: false, permitido: false, razon: expect.stringContaining('oferta') });
    expect(await app.get(DataSource).query('SELECT * FROM solicitudes_postventa')).toEqual([]);
  });

  it('enviar el mismo aviso dos veces deja un solo correo', async () => {
    const t = await crearApp();
    app = t.app;
    const { solicitudId } = (await app.get(PostventaService).solicitar({
      numero: 'TM-1001', email: 'ana@example.com', tipo: 'cambio', skus: ['PLN-GRI-L'], motivo: 'quiero talla XL', falla: false,
    })) as { solicitudId: string };
    const procesador = app.get(ProcesadorNotificaciones);
    await procesador.enviar({ solicitudId, evento: 'creada' });
    await procesador.enviar({ solicitudId, evento: 'creada' });
    await expect.poll(async () => (await app.get(DataSource).query('SELECT * FROM notificaciones')).length).toBe(1);
  });

  it('si Redis falla al encolar, la solicitud se crea igual y el aviso sale con el relevo', async () => {
    const t = await crearApp();
    app = t.app;
    const postventa = app.get(PostventaService);
    const db = app.get(DataSource);
    vi.spyOn(app.get<Queue>(getQueueToken(COLA_NOTIFICACIONES)), 'add').mockRejectedValueOnce(new Error('Redis caído'));

    const resultado = await postventa.solicitar({
      numero: 'TM-1001', email: 'ana@example.com', tipo: 'devolucion', skus: ['POL-NEG-M'], motivo: 'no me gustó', falla: false,
    });
    expect(resultado).toMatchObject({ creada: true });
    expect(await db.query('SELECT evento FROM avisos_pendientes')).toEqual([{ evento: 'creada' }]);
    expect(await db.query('SELECT * FROM notificaciones')).toEqual([]);

    expect(await postventa.reencolarPendientes()).toBe(1);
    await expect.poll(async () => (await db.query('SELECT * FROM notificaciones')).length, { timeout: 5_000 }).toBe(1);
    expect(await db.query('SELECT * FROM avisos_pendientes')).toEqual([]);
    expect(await postventa.reencolarPendientes()).toBe(0); // nada más que hacer
  });

  it('si Redis no responde al resolver, no deja esperando al equipo y el aviso también sale', async () => {
    const t = await crearApp();
    app = t.app;
    const postventa = app.get(PostventaService);
    const db = app.get(DataSource);
    const { solicitudId } = (await postventa.solicitar({
      numero: 'TM-1001', email: 'ana@example.com', tipo: 'cambio', skus: ['PLN-GRI-L'], motivo: 'quiero talla XL', falla: false,
    })) as { solicitudId: string };
    await expect.poll(async () => (await db.query('SELECT * FROM avisos_pendientes')).length, { timeout: 5_000 }).toBe(0);

    // Así se comporta BullMQ con Redis caído: el add queda esperando, no falla.
    vi.spyOn(app.get<Queue>(getQueueToken(COLA_NOTIFICACIONES)), 'add').mockReturnValueOnce(new Promise(() => {}));
    const inicio = Date.now();
    expect(await postventa.resolver(solicitudId, { aprobar: true, por: 'equipo' })).toMatchObject({ estado: 'aprobada' });
    expect(Date.now() - inicio).toBeLessThan(4_000); // responde a los ~2 s, no se cuelga
    expect(await db.query('SELECT evento FROM avisos_pendientes')).toEqual([{ evento: 'aprobada' }]);

    await postventa.reencolarPendientes();
    await expect
      .poll(async () => (await db.query(`SELECT asunto FROM notificaciones WHERE referencia LIKE '%-aprobada'`)).length, { timeout: 5_000 })
      .toBe(1);
  });
});

describe('POST /postventa/chat', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('con el correo correcto el modelo recibe el pedido; con otro, solo un "no encontré"', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [
        llamar('consultar_pedido', { numero: 'TM-1001', email: 'otra@example.com' }),
        texto('No encontré ese pedido.'),
        llamar('consultar_pedido', { numero: 'TM-1001', email: 'ana@example.com' }),
        texto('Tu pedido fue entregado.'),
      ],
    });
    const t = await crearApp({ modelo });
    app = t.app;

    const primera = await t.http.post('/postventa/chat').send({ pregunta: 'Pedido TM-1001, correo otra@example.com' }).expect(200);
    expect(JSON.stringify(modelo.doGenerateCalls[1].prompt)).not.toContain('POL-NEG-M');
    expect(JSON.stringify(modelo.doGenerateCalls[1].prompt)).toContain('No encontré un pedido');

    await t.http
      .post('/postventa/chat')
      .send({ pregunta: 'Perdón, es ana@example.com', conversacionId: primera.body.conversacionId })
      .expect(200);
    expect(JSON.stringify(modelo.doGenerateCalls[3].prompt)).toContain('POL-NEG-M');
  });

  it('el agente pide la solicitud y la política decide; nunca tiene cómo aprobarla', async () => {
    const modelo = new MockLanguageModelV4({
      doGenerate: [
        llamar('solicitar_postventa', { numero: 'TM-1003', email: 'carla@example.com', tipo: 'cambio', skus: ['POL-BLA-S'], motivo: 'talla M' }),
        texto('Lo siento, pasó el plazo.'),
      ],
    });
    const t = await crearApp({ modelo });
    app = t.app;
    const res = await t.http.post('/postventa/chat').send({ pregunta: 'cambio TM-1003' }).expect(200);

    expect(res.body.pasos).toEqual([expect.objectContaining({ herramienta: 'solicitar_postventa', ok: true })]);
    expect(JSON.stringify(modelo.doGenerateCalls[1].prompt)).toContain('plazo para cambios es de 30');
    const herramientas = (modelo.doGenerateCalls[0].tools ?? []).map((h) => (h.type === 'function' ? h.name : h.id));
    expect(herramientas.sort()).toEqual(['buscar_politicas', 'consultar_pedido', 'solicitar_postventa']);
  });
});

describe('El equipo resuelve las solicitudes', () => {
  let app: INestApplication;
  let cliente: Client | undefined;
  afterEach(async () => {
    await cliente?.close();
    cliente = undefined;
    await app?.close();
  });

  const crearSolicitud = (app: INestApplication) =>
    app.get(PostventaService).solicitar({
      numero: 'TM-1001', email: 'ana@example.com', tipo: 'devolucion', skus: ['POL-NEG-M'], motivo: 'no me gustó', falla: false,
    }) as Promise<{ solicitudId: string }>;

  it('por REST con la clave del equipo: listar, aprobar una vez, y el cliente recibe el aviso', async () => {
    const t = await crearApp();
    app = t.app;
    const { solicitudId } = await crearSolicitud(app);

    await t.http.get('/postventa/solicitudes').expect(403);
    const lista = await t.http.get('/postventa/solicitudes').set('x-staff-key', CLAVE_EQUIPO).expect(200);
    expect(lista.body).toEqual([expect.objectContaining({ id: solicitudId, pedido: expect.objectContaining({ email: 'ana@example.com' }) })]);

    const resolver = () =>
      t.http.post(`/postventa/solicitudes/${solicitudId}/resolver`).set('x-staff-key', CLAVE_EQUIPO).send({ aprobar: true, nota: 'Te llega la etiqueta hoy.' });
    expect((await resolver().expect(200)).body).toMatchObject({ estado: 'aprobada', resueltaPor: 'equipo (clave compartida)' });
    await resolver().expect(409);
    await t.http.post('/postventa/solicitudes/no-existe/resolver').set('x-staff-key', CLAVE_EQUIPO).send({ aprobar: true }).expect(404);

    await expect
      .poll(async () => (await app.get(DataSource).query(`SELECT asunto FROM notificaciones ORDER BY id`)).map((n: { asunto: string }) => n.asunto), { timeout: 5_000 })
      .toEqual([expect.stringContaining('Recibimos'), expect.stringContaining('Aprobamos')]);
  });

  it('por MCP: solo el equipo ve las herramientas, y queda registrado quién resolvió', async () => {
    const t = await crearApp();
    app = t.app;
    const { solicitudId } = await crearSolicitud(app);

    const token = (username: string) =>
      app.get(JwtTokenService, { strict: false }).generateTokenPair(`usuario-${username}`, 'cliente', '', 'http://localhost:3000/mcp', {
        user_data: { username },
      }).access_token;
    await app.listen(0);
    const { port } = app.getHttpServer().address() as { port: number };
    const conectar = async (accessToken: string) => {
      const c = new Client({ name: 'test', version: '1.0.0' });
      await c.connect(
        new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
          requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
        }),
      );
      return c;
    };

    const externo = await conectar(token('alguien-de-afuera'));
    const nombres = (await externo.listTools()).tools.map((h) => h.name);
    expect(nombres).not.toContain('resolver_solicitud');
    expect(nombres).not.toContain('solicitudes_postventa');
    await externo.close();

    cliente = await conectar(token('persona-del-equipo'));
    const pendientes = await cliente.callTool({ name: 'solicitudes_postventa', arguments: {} });
    expect(JSON.stringify(pendientes.content)).toContain(solicitudId);

    const resultado = await cliente.callTool({ name: 'resolver_solicitud', arguments: { id: solicitudId, aprobar: false, nota: 'La prenda tiene uso.' } });
    expect(resultado.isError).toBeFalsy();
    const [fila] = await app.get(DataSource).query('SELECT estado, resuelta_por, nota FROM solicitudes_postventa');
    expect(fila).toEqual({ estado: 'rechazada', resuelta_por: 'persona-del-equipo', nota: 'La prenda tiene uso.' });

    const otraVez = await cliente.callTool({ name: 'resolver_solicitud', arguments: { id: solicitudId, aprobar: true } });
    expect(otraVez.isError).toBe(true);
  });
});

describe('Postventa: casos borde', () => {
  let app: INestApplication;
  afterEach(() => app?.close());

  it('rechazar sin nota no se puede (el cliente recibiría un rechazo sin motivo)', async () => {
    const t = await crearApp();
    app = t.app;
    const { solicitudId } = (await app.get(PostventaService).solicitar({
      numero: 'TM-1001', email: 'ana@example.com', tipo: 'cambio', skus: ['PLN-GRI-L'], motivo: 'talla XL', falla: false,
    })) as { solicitudId: string };
    await t.http.post(`/postventa/solicitudes/${solicitudId}/resolver`).set('x-staff-key', CLAVE_EQUIPO).send({ aprobar: false }).expect(400);
    await expect(app.get(PostventaService).resolver(solicitudId, { aprobar: false, nota: '  ', por: 'x' })).rejects.toThrow(/nota/);
  });

  it('si ya hay una pendiente, informa esa (no la que se intentó crear)', async () => {
    const t = await crearApp();
    app = t.app;
    const postventa = app.get(PostventaService);
    await postventa.solicitar({ numero: 'TM-1001', email: 'ana@example.com', tipo: 'cambio', skus: ['PLN-GRI-L'], motivo: 'talla XL', falla: false });
    const segunda = await postventa.solicitar({
      numero: 'TM-1001', email: 'ana@example.com', tipo: 'devolucion', skus: ['POL-NEG-M'], motivo: 'no me gustó', falla: false,
    });
    expect(segunda).toMatchObject({ creada: false, yaExiste: true, solicitudPendiente: { tipo: 'cambio', skus: ['PLN-GRI-L'] } });
    expect(segunda).not.toHaveProperty('permitido');
  });

  it('al volver a sembrar, los pedidos de demo recuperan sus fechas relativas a hoy', async () => {
    const t = await crearApp();
    app = t.app;
    const db = app.get(DataSource);
    await db.query(`UPDATE pedidos SET entregado_en = '2020-01-01' WHERE numero = 'TM-1001'`);
    await app.get(PedidosSeed).sembrar();
    const [fila] = await db.query(`SELECT entregado_en::text AS fecha FROM pedidos WHERE numero = 'TM-1001'`);
    expect(fila.fecha).toBe(haceDias(5));
  });
});

