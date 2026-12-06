import type { INestApplication } from '@nestjs/common';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { JwtTokenService } from '@rekog/mcp-nest-auth';
import { DataSource } from 'typeorm';
import { afterEach, describe, expect, it } from 'vitest';
import { crearApp } from './helpers';

const RECURSO = 'http://localhost:3000/mcp'; // PUBLIC_URL + /mcp (test/setup.ts)

// Un access token como el que entrega el servidor después del login con GitHub.
function token(app: INestApplication, username: string, recurso = RECURSO) {
  return app
    .get(JwtTokenService, { strict: false })
    .generateTokenPair(`usuario-${username}`, 'cliente-de-prueba', '', recurso, {
      user_data: { username },
    }).access_token;
}

async function clienteMcp(app: INestApplication, accessToken: string) {
  await app.listen(0);
  const { port } = app.getHttpServer().address() as { port: number };
  const cliente = new Client({ name: 'test', version: '1.0.0' });
  await cliente.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
    }),
  );
  return cliente;
}

describe('OAuth en el servidor MCP', () => {
  let app: INestApplication;
  let cliente: Client | undefined;
  afterEach(async () => {
    await cliente?.close();
    cliente = undefined;
    await app?.close();
  });

  it('sin token responde 401 y le dice al cliente dónde autenticarse', async () => {
    const t = await crearApp();
    app = t.app;
    const res = await t.http
      .post('/mcp')
      .set('accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
    expect(res.headers['www-authenticate']).toContain(
      'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource"',
    );
  });

  it('publica la metadata que usan Claude y otros clientes para descubrir el login', async () => {
    const t = await crearApp();
    app = t.app;
    const recurso = await t.http.get('/.well-known/oauth-protected-resource').expect(200);
    expect(recurso.body).toMatchObject({ resource: RECURSO, authorization_servers: ['http://localhost:3000'] });

    const servidor = await t.http.get('/.well-known/oauth-authorization-server').expect(200);
    expect(servidor.body).toMatchObject({
      registration_endpoint: 'http://localhost:3000/register',
      code_challenge_methods_supported: expect.arrayContaining(['S256']),
    });
  });

  it('un cliente se registra solo (registro dinámico) y el login se delega a GitHub', async () => {
    const t = await crearApp();
    app = t.app;
    const registro = await t.http
      .post('/register')
      .send({ client_name: 'Claude', redirect_uris: ['http://localhost:9999/cb'], token_endpoint_auth_method: 'none' })
      .expect(201);
    expect(registro.body.client_id).toBeTruthy();

    const login = await t.http
      .get('/authorize')
      .query({
        response_type: 'code',
        client_id: registro.body.client_id,
        redirect_uri: 'http://localhost:9999/cb',
        code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        code_challenge_method: 'S256',
        state: 'abc',
        resource: RECURSO,
      })
      .expect(302);
    expect(login.headers.location).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?.*client_id=github-client-de-prueba/);
  });

  it('un token emitido para otro servidor no sirve aquí', async () => {
    const t = await crearApp();
    app = t.app;
    await t.http
      .post('/mcp')
      .set('authorization', `Bearer ${token(app, 'persona-del-equipo', 'https://otro-servidor.cl/mcp')}`)
      .set('accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
  });
});

describe('Herramientas según el rol', () => {
  let app: INestApplication;
  let cliente: Client | undefined;
  afterEach(async () => {
    await cliente?.close();
    cliente = undefined;
    await app?.close();
  });

  it('un usuario cualquiera no ve ajustar_stock y si la llama se rechaza', async () => {
    ({ app } = await crearApp());
    cliente = await clienteMcp(app, token(app, 'cliente-cualquiera'));

    const nombres = (await cliente.listTools()).tools.map((t) => t.name);
    expect(nombres).toContain('recomendar_productos');
    expect(nombres).not.toContain('ajustar_stock');

    await expect(
      cliente.callTool({ name: 'ajustar_stock', arguments: { sku: 'POL-NEG-M', cantidad: 5, motivo: 'intento' } }),
    ).rejects.toThrow(/requires roles: equipo/);
  });

  it('alguien del equipo ve ajustar_stock, marcada como destructiva, y puede usarla', async () => {
    const t = await crearApp();
    app = t.app;
    cliente = await clienteMcp(app, token(app, 'Persona-Del-Equipo')); // sin importar mayúsculas

    const ajustar = (await cliente.listTools()).tools.find((t) => t.name === 'ajustar_stock');
    expect(ajustar?.annotations).toMatchObject({ destructiveHint: true });

    const r = await cliente.callTool({
      name: 'ajustar_stock',
      arguments: { sku: 'POL-NEG-M', cantidad: 5, motivo: 'llegó mercadería' },
    });
    expect(r.isError).toBeFalsy();
    expect((await t.http.get('/productos/POL-NEG-M')).body.stock).toBe(8);
  });

  it('el mismo ajuste por MCP con la misma clave se aplica una sola vez', async () => {
    const t = await crearApp();
    app = t.app;
    cliente = await clienteMcp(app, token(app, 'persona-del-equipo'));
    const ajuste = { sku: 'POL-NEG-M', cantidad: -2, motivo: 'venta en tienda', claveIdempotencia: 'venta-0001-abc' };

    // El cliente reintenta la misma llamada (por ejemplo, tras un timeout): mismo resultado, sin restar de nuevo.
    const primera = await cliente.callTool({ name: 'ajustar_stock', arguments: ajuste });
    const reintento = await cliente.callTool({ name: 'ajustar_stock', arguments: ajuste });
    expect(primera.isError).toBeFalsy();
    expect(reintento.isError).toBeFalsy();
    expect((await t.http.get('/productos/POL-NEG-M')).body.stock).toBe(1);

    // La misma clave con otro ajuste no es un reintento: se rechaza en vez de ignorarlo en silencio.
    const otro = await cliente.callTool({ name: 'ajustar_stock', arguments: { ...ajuste, cantidad: -1 } });
    expect(otro.isError).toBe(true);
    expect((await t.http.get('/productos/POL-NEG-M')).body.stock).toBe(1);

    // La clave queda con el usuario como prefijo: no choca con la de otra persona ni con los ids del asistente.
    const registro = await app.get(DataSource).query('SELECT referencia, cantidad FROM ajustes_stock');
    expect(registro).toEqual([{ referencia: 'mcp:persona-del-equipo:venta-0001-abc', cantidad: -2 }]);
  });
});

describe('Resources, prompts y salud', () => {
  let app: INestApplication;
  let cliente: Client | undefined;
  afterEach(async () => {
    await cliente?.close();
    cliente = undefined;
    await app?.close();
  });

  it('cada política se puede leer como resource, y no se puede salir de la carpeta', async () => {
    ({ app } = await crearApp());
    cliente = await clienteMcp(app, token(app, 'cliente-cualquiera'));

    const { resourceTemplates } = await cliente.listResourceTemplates();
    expect(resourceTemplates.map((r) => r.uriTemplate)).toEqual(['politica://{slug}']);

    const despacho = await cliente.readResource({ uri: 'politica://despacho' });
    expect(despacho.contents[0]).toMatchObject({ mimeType: 'text/markdown' });
    expect((despacho.contents[0] as { text: string }).text).toMatch(/^# Despacho/);

    await expect(cliente.readResource({ uri: 'politica://..%2F..%2F.env' })).rejects.toThrow(/No existe la política/);
  });

  it('el prompt responder_cliente arma el mensaje con las instrucciones', async () => {
    ({ app } = await crearApp());
    cliente = await clienteMcp(app, token(app, 'cliente-cualquiera'));
    const prompt = await cliente.getPrompt({ name: 'responder_cliente', arguments: { mensaje: '¿Llega a Arica?' } });
    const texto = (prompt.messages[0].content as { text: string }).text;
    expect(texto).toContain('no inventes datos');
    expect(texto).toContain('¿Llega a Arica?');
  });

  it('/salud revisa Postgres y Redis', async () => {
    const t = await crearApp();
    app = t.app;
    const res = await t.http.get('/salud').expect(200);
    expect(res.body).toEqual({ estado: 'ok', postgres: 'ok', redis: 'ok' });
  });
});
