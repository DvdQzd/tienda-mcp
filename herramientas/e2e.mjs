// Prueba de punta a punta de la app final (rama main / modulo-09) contra un servidor ya levantado.
// Es una herramienta para desarrollar el curso, no parte de una lección.
//
// Antes de correrla:
//   docker compose up -d                       # Postgres y Redis
//   cp .env.example .env                       # mock, sin API key
//   # en .env: STAFF_API_KEY con 32 caracteres o más
//   npm run build && npm run start:prod        # o npm run start:dev
//
// Correrla (Node 22.22.3 o superior, sin dependencias):
//   STAFF_API_KEY=<la misma del .env> node herramientas/e2e.mjs [http://localhost:3000]
//
// Espera los valores por defecto de LIMITE_ASISTENTE_POR_MINUTO (20) y TRUST_PROXY (1):
// cada grupo de pedidos usa su propia IP en X-Forwarded-For, para no gastar el límite de otro.
// Deja datos en la base (un producto E2E-..., trazas, una conversación): córrela sobre una base de prueba.
// Sale con código 1 si alguna comprobación falla.

import { randomUUID } from 'node:crypto';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const CLAVE = process.env.STAFF_API_KEY;
if (!CLAVE) {
  console.error('Falta STAFF_API_KEY (la misma que usa el servidor).');
  process.exit(2);
}

const EQ = { 'x-staff-key': CLAVE };
const MCP = { accept: 'application/json, text/event-stream' };
const corrida = Math.floor(Math.random() * 200) + 20; // segundo octeto de las IPs de esta corrida
let ipN = 0;
const nuevaIp = () => `10.${corrida}.${Math.floor(++ipN / 250)}.${(ipN % 250) + 1}`;
const ok = [];
const fallas = [];

async function pedir(metodo, ruta, { cuerpo, headers = {}, ip, texto = false } = {}) {
  const res = await fetch(BASE + ruta, {
    method: metodo,
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip ?? nuevaIp(), ...headers },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(60_000),
  });
  const crudo = await res.text();
  let body = crudo;
  if (!texto) {
    try {
      body = JSON.parse(crudo);
    } catch {
      // queda como texto
    }
  }
  return { s: res.status, b: body, h: res.headers };
}

function check(nombre, cond, detalle = '') {
  (cond ? ok : fallas).push(nombre);
  const extra = cond ? '' : `  -> ${JSON.stringify(detalle).slice(0, 400)}`;
  console.log(`${cond ? '  ok    ' : '  FALLA '}${nombre}${extra}`);
}

const ver = (x, n = 200) => console.log('       ', (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, n));
const esLista = (x) => Array.isArray(x);
const q = (t) => encodeURIComponent(t);

async function salud() {
  console.log('== Salud');
  const { s, b } = await pedir('GET', '/salud');
  check('GET /salud 200 con postgres y redis ok', s === 200 && b.estado === 'ok', { s, b });
}

async function productos() {
  console.log('== Productos (REST)');
  let r = await pedir('GET', `/productos?q=${q('polerón gris')}`);
  check('buscar "polerón gris" encuentra PLN-GRI-L', r.s === 200 && r.b.some((p) => p.sku === 'PLN-GRI-L'), r);
  r = await pedir('GET', '/productos/stock-bajo');
  const stocks = esLista(r.b) ? r.b.map((p) => p.stock) : [];
  check('stock-bajo ordenado de menor a mayor', r.s === 200 && stocks.length > 0 && stocks.every((v, i) => i === 0 || stocks[i - 1] <= v), r);
  r = await pedir('GET', '/productos/stock-bajo?umbral=abc');
  check('stock-bajo?umbral=abc -> 400', r.s === 400, r);
  r = await pedir('GET', '/productos/stock-bajo?umbral=');
  check('stock-bajo?umbral= (vacío) -> 200', r.s === 200, r);
  r = await pedir('GET', '/productos/POL-NEG-M');
  check('GET /productos/POL-NEG-M 200', r.s === 200 && r.b.sku === 'POL-NEG-M', r);
  r = await pedir('GET', '/productos/NO-EXISTE');
  check('GET /productos/NO-EXISTE 404 con el SKU en el mensaje', r.s === 404 && JSON.stringify(r.b).includes('NO-EXISTE'), r);

  const sku = `E2E-${randomUUID().slice(0, 6).toUpperCase()}-M`;
  const nuevo = { sku, nombre: 'Polera e2e azul', categoria: 'polera', talla: 'M', color: 'Azul', precioClp: 12990, stock: 4 };
  r = await pedir('POST', '/productos', { cuerpo: nuevo });
  check('POST /productos sin clave -> 403', r.s === 403, r);
  r = await pedir('POST', '/productos', { cuerpo: nuevo, headers: EQ });
  check('POST /productos con clave -> 201 (color normalizado)', r.s === 201 && r.b.color === 'azul', r);
  r = await pedir('POST', '/productos', { cuerpo: nuevo, headers: EQ });
  check('POST /productos SKU repetido -> 409', r.s === 409, r);
  r = await pedir('POST', '/productos', { cuerpo: { ...nuevo, sku: 'X', precioClp: -1 }, headers: EQ });
  check('POST /productos inválido -> 400', r.s === 400, r);
  r = await pedir('PATCH', `/productos/${sku}`, { cuerpo: { precioClp: 13990 }, headers: EQ });
  check('PATCH precio con clave -> 200 y precio nuevo', r.s === 200 && r.b.precioClp === 13990, r);
  r = await pedir('PATCH', `/productos/${sku}`, { cuerpo: { stock: 99 }, headers: EQ });
  check('PATCH stock no se permite (400 o no cambia)', r.s === 400 || (r.s === 200 && r.b.stock === 4), r);
  await new Promise((fin) => setTimeout(fin, 3000)); // el producto nuevo se vectoriza en la cola
  r = await pedir('GET', '/productos/vectorizacion');
  check('vectorización sin pendientes (incluye el producto nuevo)', r.s === 200 && r.b.pendientes === 0, r);
}

async function asistente() {
  console.log('== Asistente');
  let r = await pedir('POST', '/asistente/preguntar', { cuerpo: { pregunta: '¿Qué es una polera?' } });
  check('preguntar -> 200 con respuesta y uso', r.s === 200 && typeof r.b.respuesta === 'string' && r.b.uso, r);
  r = await pedir('POST', '/asistente/preguntar', { cuerpo: { pregunta: '   ' } });
  check('preguntar vacío -> 400', r.s === 400, r);
  r = await pedir('POST', '/asistente/stream', { cuerpo: { pregunta: 'hola stream' }, texto: true });
  check('stream -> 200 con texto', r.s === 200 && r.b.length > 0, r);
  r = await pedir('POST', '/asistente/buscar', { cuerpo: { pregunta: 'Busco un poleron gris talla L por menos de 35 lucas' } });
  check('buscar -> entendido, filtros y productos', r.s === 200 && r.b.entendido && esLista(r.b.productos), r);
  r = await pedir('POST', '/asistente/chat', { cuerpo: { pregunta: '¿Qué polerones grises tienen?' } });
  const conv = r.b?.conversacionId;
  check('chat turno 1 -> conversacionId y pasos con herramienta', r.s === 200 && conv && esLista(r.b.pasos) && r.b.pasos.length > 0, r);
  r = await pedir('POST', '/asistente/chat', { cuerpo: { pregunta: '¿Y en talla XL?', conversacionId: conv } });
  check('chat turno 2 en la misma conversación', r.s === 200 && r.b.conversacionId === conv, r);
  r = await pedir('POST', '/asistente/chat', { cuerpo: { pregunta: 'hola', conversacionId: randomUUID() } });
  check('chat con conversacionId inexistente -> 404', r.s === 404, r);
  r = await pedir('POST', '/asistente/chat', { cuerpo: { aprobaciones: [{ aprobacionId: 'x', aprobar: true }] } });
  check('aprobaciones sin conversacionId -> 400', r.s === 400, r);
}

async function tareas() {
  console.log('== Tareas (colas)');
  let r = await pedir('POST', '/asistente/tareas', { cuerpo: { pregunta: 'Revisa el stock bajo y arma un pedido al proveedor' } });
  const id = r.b?.id;
  check('POST tarea -> 202 con id', r.s === 202 && id, r);
  let estado;
  for (let i = 0; i < 30 && !['completed', 'failed'].includes(estado); i++) {
    if (i) await new Promise((fin) => setTimeout(fin, 1000));
    r = await pedir('GET', `/asistente/tareas/${id}`);
    estado = r.b?.estado;
  }
  check('la tarea termina en completed', estado === 'completed', r);
  r = await pedir('GET', '/asistente/tareas/no-es-uuid');
  check('tarea con id inválido -> 404', r.s === 404, r);
  r = await pedir('GET', `/asistente/tareas/${randomUUID()}`);
  check('tarea inexistente -> 404', r.s === 404, r);
}

async function documentos() {
  console.log('== Documentos (RAG)');
  let r = await pedir('GET', `/documentos/buscar?q=${q('¿puedo cambiar la talla de un producto en oferta?')}`);
  check('buscar en políticas -> fragmentos', r.s === 200 && esLista(r.b) && r.b.length > 0, r);
  if (esLista(r.b)) ver(r.b.map((f) => `${f.titulo} (${Number(f.distancia).toFixed(2)})`).join(' · '));
  r = await pedir('GET', '/documentos/buscar?q=ab');
  check('buscar con q corto -> 400', r.s === 400, r);
  r = await pedir('POST', '/documentos/indexar', { cuerpo: {} });
  check('indexar sin clave -> 403', r.s === 403, r);
  r = await pedir('POST', '/documentos/indexar', { cuerpo: {}, headers: EQ });
  check('indexar con clave -> 2xx', r.s >= 200 && r.s < 300, r);
}

async function postventa() {
  console.log('== Postventa');
  let r = await pedir('POST', '/postventa/chat', { cuerpo: { pregunta: 'Hola, quiero devolver la polera negra del pedido TM-1001' } });
  check('postventa/chat -> 200 con conversacionId', r.s === 200 && r.b.conversacionId, r);
  r = await pedir('GET', '/postventa/solicitudes');
  check('solicitudes sin clave -> 403', r.s === 403, r);
  r = await pedir('GET', '/postventa/solicitudes', { headers: EQ });
  check('solicitudes con clave -> lista', r.s === 200 && esLista(r.b), r);
  r = await pedir('GET', '/postventa/solicitudes?estado=otra', { headers: EQ });
  check('solicitudes?estado inválido -> 400', r.s === 400, r);
  r = await pedir('POST', `/postventa/solicitudes/${randomUUID()}/resolver`, { cuerpo: { aprobar: true }, headers: EQ });
  check('resolver solicitud inexistente -> 404', r.s === 404, r);
  r = await pedir('POST', `/postventa/solicitudes/${randomUUID()}/resolver`, { cuerpo: { aprobar: false }, headers: EQ });
  check('rechazar sin nota -> 400', r.s === 400, r);
}

async function mcp() {
  console.log('== MCP (sin OAuth: modo desarrollo)');
  const rpc = (method, params = {}, headers = {}) =>
    pedir('POST', '/mcp', { cuerpo: { jsonrpc: '2.0', id: 1, method, params }, headers: { ...MCP, ...headers } });
  let r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
  check('initialize -> serverInfo', r.s === 200 && r.b.result?.serverInfo, r);
  r = await rpc('tools/list');
  const nombres = (r.b.result?.tools ?? []).map((t) => t.name).sort();
  ver(nombres.join(', '));
  check(
    'tools/list sin login: las 5 públicas, sin ajustar_stock ni las de postventa',
    nombres.length === 5 && !nombres.includes('ajustar_stock') && !nombres.includes('resolver_solicitud'),
    nombres,
  );
  const llamadas = {
    buscar_productos: { texto: 'polerón gris' },
    consultar_stock: { sku: 'POL-NEG-M' },
    productos_stock_bajo: { umbral: 5 },
    recomendar_productos: { necesidad: 'algo abrigado para el invierno' },
    buscar_politicas: { pregunta: '¿puedo cambiar la talla de un producto en oferta?' },
  };
  for (const [nombre, args] of Object.entries(llamadas)) {
    r = await rpc('tools/call', { name: nombre, arguments: args });
    check(`tools/call ${nombre}`, r.s === 200 && r.b.result && !r.b.result.isError, r);
  }
  r = await rpc('tools/call', { name: 'consultar_stock', arguments: { sku: 'NO-EXISTE' } });
  check('consultar_stock NO-EXISTE -> isError', r.b.result?.isError === true, r);
  r = await rpc('tools/call', { name: 'ajustar_stock', arguments: { sku: 'POL-NEG-M', cantidad: 1, motivo: 'e2e' } });
  check('ajustar_stock sin rol -> rechazada', r.s !== 200 || r.b.error || r.b.result?.isError, r);
  r = await rpc('resources/templates/list');
  check('plantilla politica://{slug}', (r.b.result?.resourceTemplates ?? []).some((t) => t.uriTemplate === 'politica://{slug}'), r);
  r = await rpc('resources/read', { uri: 'politica://despacho' });
  check('resources/read politica://despacho', r.s === 200 && r.b.result?.contents?.length > 0, r);
  r = await rpc('prompts/get', { name: 'responder_cliente', arguments: { mensaje: '¿Tienen el polerón canguro en L?' } });
  check('prompts/get responder_cliente', r.s === 200 && r.b.result?.messages?.length > 0, r);
  r = await rpc('tools/list', {}, { origin: 'https://sitio-malicioso.example' });
  check('Origin ajeno en /mcp -> 403', r.s === 403, r);
  r = await pedir('GET', '/mcp', { headers: MCP });
  check('GET /mcp -> 405', r.s === 405, r);
}

async function observabilidad() {
  console.log('== Observabilidad');
  let r = await pedir('GET', '/observabilidad/resumen');
  check('resumen sin clave -> 403', r.s === 403, r);
  r = await pedir('GET', '/observabilidad/resumen?dias=1', { headers: EQ });
  check('resumen con clave -> 200', r.s === 200, r);
  r = await pedir('GET', '/observabilidad/llamadas?limite=5', { headers: EQ });
  check('llamadas -> lista con trazas', r.s === 200 && esLista(r.b) && r.b.length > 0, r);
  const requestId = `e2e-${randomUUID().slice(0, 8)}`;
  r = await pedir('POST', '/asistente/preguntar', { cuerpo: { pregunta: 'traza con id' }, headers: { 'x-request-id': requestId } });
  check('x-request-id vuelve en la respuesta', r.h.get('x-request-id') === requestId, Object.fromEntries(r.h));
  r = await pedir('GET', `/observabilidad/llamadas?requestId=${requestId}`, { headers: EQ });
  check('la traza se encuentra por requestId', r.s === 200 && esLista(r.b) && r.b.length >= 1, r);
}

async function limitePorIp() {
  console.log('== Límite por IP');
  const ip = nuevaIp();
  const codigos = [];
  for (let i = 0; i < 21; i++) codigos.push((await pedir('POST', '/asistente/preguntar', { cuerpo: { pregunta: 'x' }, ip })).s);
  check('20 por minuto pasan y la 21 recibe 429', codigos.slice(0, 20).every((c) => c === 200) && codigos[20] === 429, codigos);
  const r = await pedir('GET', '/productos/stock-bajo', { ip });
  check('el límite no afecta a /productos', r.s === 200, r);
}

for (const grupo of [salud, productos, asistente, tareas, documentos, postventa, mcp, observabilidad, limitePorIp]) {
  try {
    await grupo();
  } catch (error) {
    check(`${grupo.name}: sin excepciones`, false, String(error));
  }
}
console.log(`\nResultado: ${ok.length} ok, ${fallas.length} fallas`);
for (const f of fallas) console.log('  FALLA:', f);
process.exit(fallas.length ? 1 : 0);
