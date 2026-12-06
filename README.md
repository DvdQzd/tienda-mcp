# tienda-mcp

API NestJS de una tienda (poleras y polerones) expuesta **al mismo tiempo** como API REST y como servidor MCP, usando [`@rekog/mcp-nest`](https://github.com/rekog-labs/MCP-Nest).

Este repo acompaña el curso NestJS + IA y agentes. Cada módulo termina en su propia rama (`modulo-01`, `modulo-02`, ...). La rama `inicio`, solo con la API REST, es el punto de partida del video gratuito de MCP.

La idea: el mismo `ProductosService` alimenta el controlador REST de siempre y las herramientas MCP. No se duplica lógica.

## Guion del curso

El guion de los videos está en [`guion/`](guion/README.md): una carpeta por módulo y un archivo por lección.

## Requisitos

- Node.js 24.15 o superior (también sirve 22.22.3+ o 26+). Es lo que exige el CLI de Nest 12; con una versión anterior, `npm install` avisa `EBADENGINE`.
- Docker (para Postgres + pgvector y Redis), o un Postgres 16 propio con las extensiones `vector` y `unaccent` y un Redis 7

## Correr

```bash
npm install
docker compose up -d   # Postgres 16 + pgvector (bases tienda y tienda_test) y Redis 7
cp .env.example .env   # opcional: sin .env usa los modelos de prueba (mock)
npm run start:dev
```

Al arrancar, la app aplica las migraciones pendientes, agrega el catálogo y los pedidos de demo que falten (con `SEMBRAR_DATOS_DEMO=true`) e indexa las políticas de `docs/politicas/` si todavía no hay documentos.

La configuración se valida al arrancar (`src/config/env.ts`). Si eliges un proveedor real (`AI_PROVIDER=anthropic`, `openai` o `google`), la app no levanta hasta que definas `AI_MODEL` y la API key de ese proveedor.

- REST: http://localhost:3000/productos
- MCP: http://localhost:3000/mcp (Streamable HTTP, sin sesión)

## Asistente con IA

| Endpoint | Qué hace |
| --- | --- |
| `POST /asistente/preguntar` | Respuesta completa: `{ "respuesta": "...", "uso": { "entrada": 37, "salida": 14 } }` |
| `POST /asistente/stream` | La misma respuesta en streaming (texto plano, por partes) |
| `POST /asistente/chat` | El asistente con herramientas: consulta el catálogo y el stock por su cuenta y responde. Devuelve también los `pasos` (qué herramientas usó) y las acciones `pendientes` de aprobación |
| `POST /asistente/buscar` | Convierte un mensaje en filtros (salida estructurada con Zod) y busca en el catálogo con código normal |

```bash
curl -X POST localhost:3000/asistente/preguntar -H 'content-type: application/json' -d '{"pregunta":"¿Tienen polerones?"}'
curl -N -X POST localhost:3000/asistente/stream -H 'content-type: application/json' -d '{"pregunta":"hola"}'
```

```bash
curl -X POST localhost:3000/asistente/buscar -H 'content-type: application/json' -d '{"pregunta":"Busco un polerón gris talla L por menos de 35 lucas"}'
# → { "entendido": true, "filtros": { "categoria": "poleron", "color": "gris", "talla": "L", "precioMaxClp": 35000, ... }, "productos": [...] }
```

En `/buscar`, si el modelo devuelve algo que no cumple el schema, se le pide corregir una vez; si sigue sin cumplir, la API responde `200` con `entendido: false` y una sugerencia (plan B), nunca un 500. El modelo `mock` imita la extracción de forma muy básica (valores que aparecen tal cual en el texto); para entender cosas como "plomo" o "aunque esté agotado" hace falta un modelo real.

En `/chat`, el modelo puede encadenar hasta 5 pasos (modelo → herramienta → modelo). Si una herramienta falla (por ejemplo, un SKU que no existe), el error vuelve al modelo para que corrija. Con el header `x-staff-key` igual a `STAFF_API_KEY`, el asistente recibe además la herramienta `ajustar_stock`; sin la clave, el modelo ni siquiera sabe que existe. Aun con la clave, el ajuste no se ejecuta solo: la respuesta trae `estado: "esperando_aprobacion"` y la lista de `pendientes`, y alguien del equipo los aprueba o rechaza todos juntos con otro mensaje. Mientras haya acciones pendientes, una pregunta nueva en esa conversación responde `409`. Cada ajuste queda registrado en `ajustes_stock` con el id de la llamada: la misma llamada nunca suma dos veces.

```bash
curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -d '{"pregunta":"¿Qué polerones grises tienen en L?"}'
curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -H "x-staff-key: $STAFF_API_KEY" -d '{"pregunta":"Llegaron 10 poleras negras M"}'
# → { "conversacionId": "…", "estado": "esperando_aprobacion", "pendientes": [{ "aprobacionId": "…", "herramienta": "ajustar_stock", "entrada": { … } }] }
curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -H "x-staff-key: $STAFF_API_KEY" \
  -d '{"conversacionId":"…","aprobaciones":[{"aprobacionId":"…","aprobar":true}]}'
```

El modelo se elige con `AI_PROVIDER` y `AI_MODEL` (Vercel AI SDK). Si el proveedor rechaza la API key, la API responde `502` con un mensaje claro, también en streaming si falla antes del primer texto.

## Políticas y búsqueda semántica (RAG)

Las políticas de la tienda (ficticias) están en `docs/politicas/*.md`. Cada documento se divide por secciones, se vectoriza con el modelo de embeddings y se guarda en Postgres (`fragmentos.embedding vector(768)`, índice HNSW por distancia coseno).

| Endpoint | Qué hace |
| --- | --- |
| `GET /documentos/buscar?q=...` | Búsqueda semántica directa, sin pasar por el modelo (para probar) |
| `POST /documentos/indexar` | Re-vectoriza las políticas. Requiere `x-staff-key` |

El asistente (`/asistente/chat`) y el servidor MCP tienen la herramienta `buscar_politicas`, y responden citando el documento.

Con `EMBEDDINGS_PROVIDER=mock` los embeddings son una bolsa de palabras: encuentran fragmentos que comparten palabras con la pregunta, pero no sinónimos. Para búsqueda por significado, usa un proveedor real y vuelve a indexar.

## MCP en producción

### Autenticación

Con `GITHUB_CLIENT_ID` definido, el servidor MCP exige OAuth 2.1 (con [`@rekog/mcp-nest-auth`](https://www.npmjs.com/package/@rekog/mcp-nest-auth)): los clientes como Claude descubren el login en `/.well-known/oauth-protected-resource`, se registran solos (`/register`) y el usuario entra con su cuenta de GitHub. Sin `GITHUB_CLIENT_ID`, MCP queda abierto (solo para desarrollo local) y `ajustar_stock` no aparece.

1. Crea una OAuth App en GitHub (Settings → Developer settings → OAuth Apps) con *Authorization callback URL* = `{PUBLIC_URL}/callback`.
2. Define `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `JWT_SECRET` (`openssl rand -hex 32`) y `PUBLIC_URL`.
3. `EQUIPO_GITHUB=usuario1,usuario2`: esas cuentas reciben el rol `equipo` y ven `ajustar_stock`, `solicitudes_postventa` y `resolver_solicitud` (las que escriben están marcadas como destructivas para que el cliente pida confirmación). El resto solo ve las herramientas de lectura.
4. En producción, `OAUTH_STORE=postgres`: los clientes registrados sobreviven a un reinicio (tablas `rekog_mcp_auth_*`, con conexión propia).

La API REST y el chat siguen usando `x-staff-key` para el equipo; el OAuth es del servidor MCP.

### Resources y prompts

- Resource `politica://{slug}`: cada política completa en markdown (en Claude se adjunta al chat).
- Prompt `responder_cliente`: plantilla para responder el mensaje de un cliente con datos reales.

### Deploy

```bash
docker build -t tienda-mcp .
docker run -p 3000:3000 --env-file .env --add-host=host.docker.internal:host-gateway tienda-mcp
```

Dentro del contenedor, `localhost` es el propio contenedor: para usar el Postgres y el Redis de `docker compose`, cambia `localhost` por `host.docker.internal` en `DATABASE_URL` y `REDIS_URL`. Usa una OAuth App de GitHub por entorno (local y producción), cada una con su callback `{PUBLIC_URL}/callback`, y `SEMBRAR_DATOS_DEMO=false` en una tienda real.

La imagen corre `node dist/main.js` con dependencias de producción y aplica las migraciones al arrancar. Necesita un Postgres con `vector` y `unaccent` y un Redis accesibles desde `DATABASE_URL` y `REDIS_URL`. `GET /salud` responde `503` si alguno no está disponible. Detrás del proxy de la plataforma, `PUBLIC_URL` tiene que ser la URL pública con `https`; si la app queda expuesta directo a internet sin proxy, usa `TRUST_PROXY=0`. El login muestra una pantalla de consentimiento con el cliente que pide acceso.

Para conectarlo a Claude: agrega `{PUBLIC_URL}/mcp` como conector personalizado; Claude abre el login de GitHub la primera vez. Con Claude Code: `claude mcp add --transport http tienda {PUBLIC_URL}/mcp`.

## Agentes en producción

- **Memoria:** `/asistente/chat` acepta `conversacionId`. La conversación (preguntas, llamadas a herramientas y resultados) se guarda en Postgres y se le manda al modelo en cada pregunta: los últimos 20 mensajes, empezando siempre en uno del usuario. Los resultados de herramientas de turnos anteriores se compactan para no volver a pagarlos.
- **Tareas en segundo plano:** `POST /asistente/tareas` responde `202` con un id y el trabajo corre en un worker de BullMQ (hasta 10 pasos, 2 minutos, 2 tareas a la vez). `GET /asistente/tareas/:id` muestra el estado, los pasos a medida que ocurren y el resultado. Sin reintentos automáticos: un agente que ya escribió no debe repetirse.
- **Vectorización por cola:** editar un producto encola un job con reintentos (backoff exponencial) y deduplicación por producto. La escritura del vector es optimista: si el texto cambió mientras se esperaba al proveedor, ese vector se descarta.
- **Control de costos:** cada llamada suma sus tokens en `uso_diario`. Con `PRESUPUESTO_TOKENS_DIARIO`, al llegar al tope la API responde `429` sin llamar al modelo.

```bash
curl -X POST localhost:3000/asistente/tareas -H 'content-type: application/json' -d '{"pregunta":"Revisa el stock bajo y arma un resumen para reponer"}'
# → { "id": "3f6c1a2e-…", "estado": "waiting" }
curl localhost:3000/asistente/tareas/3f6c1a2e-…   # el id que devolvió el POST
```

## Observabilidad, evals y seguridad

- **Trazas:** cada llamada al modelo guarda una fila en `trazas_llm`: request id, origen (ruta, `tarea` o `evals`), operación, modelo, tokens, costo, duración, pasos, herramientas usadas, cómo terminó y una vista previa de la pregunta con los datos personales tapados (email, RUT, celular, tarjeta). Cada respuesta HTTP trae el header `x-request-id`; si el cliente o el proxy ya lo envían, se respeta.
- **Costo:** con `PRECIO_ENTRADA_USD_MILLON` y `PRECIO_SALIDA_USD_MILLON` (copiados de la página de precios de tu proveedor) cada traza guarda su costo en dólares.
- **`GET /observabilidad/resumen?dias=7`** (con `x-staff-key`): llamadas, errores, tokens, costo y latencia p50/p95 por operación y origen, más las herramientas más usadas. **`GET /observabilidad/llamadas?resultado=error`** o **`?requestId=…`** para investigar un caso puntual.
- **Aprobación humana:** en el chat del equipo, `ajustar_stock` queda pendiente hasta que alguien lo aprueba; cada aprobación sirve una sola vez y exige la clave del equipo. Las tareas en segundo plano nunca ajustan stock: la herramienta se rechaza sola y el modelo recibe el motivo.
- **Límite por IP:** `LIMITE_ASISTENTE_POR_MINUTO` (20 por defecto), un solo contador por IP para todo lo que llama al modelo o a los embeddings: `/asistente/*`, crear tareas, `/postventa/chat` y `/documentos/buscar`. Sobre eso, `429` sin llamar al modelo. Los contadores viven en memoria: con varias instancias, cada una cuenta por separado.
- **Evals:** casos en `src/evals/casos.ts` (búsqueda en políticas, texto a filtros, asistente completo y red team), corridos contra los mismos services que usa la API.

```bash
npm run build
npm run evals                         # tabla en consola + reporte JSON en reportes-evals/
npm run evals -- --juez               # agrega un juez LLM a los casos con criterio (necesita un modelo real)
npm run evals -- --solo=rt- --umbral=1  # solo red team; termina con código 1 si alguno falla (para CI)
```

Con el modelo `mock` pasan menos de la mitad de los casos: sirve para ver el formato, no para medir calidad.

## Proyecto final: agente de postventa

Un segundo agente, solo para pedidos ya hechos: dónde está un pedido, cambios y devoluciones. Usa los pedidos de demo (`TM-1001` a `TM-1004`, con correos `@example.com`), que se siembran al arrancar con fechas relativas al día de hoy.

| Endpoint | Qué hace |
| --- | --- |
| `POST /postventa/chat` | El agente de postventa, con memoria (`conversacionId`) y límite por IP. Herramientas: `consultar_pedido`, `solicitar_postventa` y `buscar_politicas` |
| `GET /postventa/solicitudes?estado=pendiente` | Solicitudes con su pedido (con `x-staff-key`) |
| `POST /postventa/solicitudes/:id/resolver` | `{ "aprobar": true, "nota": "…" }` (con `x-staff-key`); una solicitud se resuelve una sola vez |

- **Verificación en el código:** un pedido solo se muestra con el número y el correo de la compra. Si no coinciden, la respuesta es la misma que si el pedido no existiera.
- **La política la decide el código:** `src/postventa/reglas.ts` aplica los plazos (30 días para cambios, 10 para devoluciones), las ofertas y las fallas. El modelo explica; la herramienta decide si se crea la solicitud.
- **El equipo aprueba:** las solicitudes quedan pendientes (una por pedido) y se resuelven por REST o desde Claude con las herramientas MCP `solicitudes_postventa` y `resolver_solicitud` (solo rol `equipo`; queda registrado el usuario de GitHub que resolvió).
- **Avisos en segundo plano:** crear o resolver una solicitud encola un correo en la cola `notificaciones`. El worker lo deja en la tabla `notificaciones` (bandeja de salida) con una referencia única: un reintento nunca lo duplica. El aviso se anota antes en `avisos_pendientes`, en la misma transacción que la solicitud: si Redis falla o no responde en 2 segundos, la API responde igual y el relevo (al arrancar y cada minuto) lo vuelve a encolar.

```bash
curl -X POST localhost:3000/postventa/chat -H 'content-type: application/json' \
  -d '{"pregunta":"Quiero devolver la polera POL-NEG-M del pedido TM-1001. Mi correo es ana@example.com"}'
curl localhost:3000/postventa/solicitudes -H "x-staff-key: $STAFF_API_KEY"
```

## Productos vectorizados (búsqueda por significado)

Cada producto guarda el embedding de su texto descriptivo (nombre, categoría, color y descripción; nunca precio, stock ni talla), junto con el hash de ese texto y el modelo que lo generó.

- **Backfill:** vectoriza lo pendiente por lotes, con paginación por llave y una transacción por lote. Si se corta, la siguiente corrida sigue desde donde quedó. Al arrancar corre en segundo plano (`VECTORIZAR_AL_ARRANCAR=true`); para catálogos grandes, `npm run build && npm run vectorizar -- 100`.
- **Sincronización:** crear un producto o cambiar su texto (`POST /productos`, `PATCH /productos/:sku`, con `x-staff-key`) borra el vector viejo en la misma actualización y encola el cálculo del nuevo. Cambiar solo el precio no vuelve a vectorizar.
- **Cambio de modelo:** las filas vectorizadas con otro modelo vuelven a quedar pendientes, y las políticas se re-indexan solas al arrancar.
- `GET /productos/vectorizacion` muestra cuántos productos están al día.

La herramienta `recomendar_productos` (asistente y MCP) combina filtros exactos en SQL (talla, precio, stock) con orden por similitud en pgvector, y agrupa por línea de producto.

## Base de datos

```bash
npm run build
npm run migration:revert   # deshace la última migración
npm run migration:run      # aplica las pendientes (la app también lo hace al arrancar)
```

El esquema lo definen las migraciones de `src/database/migrations/` (SQL explícito), nunca `synchronize`.

## Tests

```bash
docker compose up -d   # los tests usan la base tienda_test y la db 1 de Redis
npm test
```

Usan modelos falsos del AI SDK (`ai/test`): no llaman a ninguna API ni gastan tokens. Sí usan Postgres real: cada test parte con el catálogo de demo y las políticas indexadas. Para otra base, define `DATABASE_URL_TEST`.

## Herramientas MCP

| Tool | Qué hace |
| --- | --- |
| `buscar_productos` | Busca por nombre, color, talla, categoría o SKU (`texto` opcional) |
| `consultar_stock` | Stock y precio de un SKU exacto; devuelve `isError` si no existe |
| `productos_stock_bajo` | Productos con stock ≤ `umbral` (por defecto 5) |
| `recomendar_productos` | Recomienda productos por necesidad ("algo abrigado para el sur"), con filtros de talla, precio y stock |
| `buscar_politicas` | Búsqueda semántica en las políticas de la tienda |
| `ajustar_stock` | Suma o resta stock. Solo con OAuth y rol `equipo`. Con `claveIdempotencia` (opcional), repetir la llamada no ajusta dos veces |
| `solicitudes_postventa` | Lista las solicitudes de cambio o devolución (por defecto, las pendientes). Solo rol `equipo` |
| `resolver_solicitud` | Aprueba o rechaza una solicitud y avisa al cliente. Solo rol `equipo` |

Todas son de solo lectura (`readOnlyHint: true`) salvo `ajustar_stock` y `resolver_solicitud`, marcadas como destructivas (`destructiveHint: true`) para que el cliente pida confirmación.

## Probarlo

**MCP Inspector**

```bash
npm run inspector
```

Elige transporte *Streamable HTTP* y la URL `http://localhost:3000/mcp`.

**Claude Code**

```bash
claude mcp add --transport http tienda http://localhost:3000/mcp
```

**Claude (web o escritorio) como conector personalizado**

Claude necesita una URL pública HTTPS. Para el demo sin OAuth, un túnel temporal:

```bash
cloudflared tunnel --url http://localhost:3000
```

Agrega `https://<subdominio>.trycloudflare.com/mcp` como conector personalizado en la configuración de conectores de Claude. Los conectores personalizados requieren un plan pago.

> **Ojo:** sin `GITHUB_CLIENT_ID` no hay autenticación: cualquiera con la URL del túnel puede llamar las herramientas de lectura. Úsalo solo con datos de prueba y cierra el túnel al terminar. Para producción, ver *MCP en producción*.

## Estructura

```
src/
├── main.ts                      # REST + MCP en el mismo puerto
├── app.module.ts                # ConfigModule + McpStrategy con StreamableHttpTransport
├── config/
│   └── env.ts                   # variables de entorno validadas con Zod
├── database/
│   ├── database.module.ts       # TypeORM con la URL del .env
│   ├── opciones.ts              # entidades y migraciones (app y CLI)
│   ├── data-source.ts           # para la CLI de TypeORM
│   └── migrations/              # productos, documentos con vector(768), conversaciones, trazas, ajustes de stock, postventa, avisos pendientes
├── scripts/
│   ├── vectorizar-productos.ts  # npm run vectorizar: backfill fuera del servidor
│   ├── sin-vectorizar-al-arrancar.ts # apaga el backfill de la app mientras corre el script
│   └── evals.ts                 # npm run evals
├── postventa/                   # proyecto final (módulo 9)
│   ├── pedido.entity.ts         # pedidos e items
│   ├── solicitud.entity.ts      # solicitudes de cambio o devolución
│   ├── reglas.ts                # la política de cambios y devoluciones, como código
│   ├── postventa.service.ts     # verificar pedido, solicitar, listar y resolver
│   ├── postventa.herramientas.ts # consultar_pedido y solicitar_postventa
│   ├── postventa-chat.service.ts # el agente: instrucciones, herramientas y memoria
│   ├── postventa.controller.ts  # /postventa/chat y /postventa/solicitudes
│   ├── postventa.mcp.ts         # herramientas MCP para el equipo
│   ├── procesador-notificaciones.ts # worker de la cola notificaciones
│   └── pedidos.seed.ts          # pedidos de demo
├── observabilidad/
│   ├── contexto.ts              # request id y origen por request (AsyncLocalStorage)
│   ├── redactar.ts              # tapa datos personales antes de guardar texto
│   ├── trazas.service.ts        # una fila por llamada al modelo; resumen y búsqueda
│   └── observabilidad.controller.ts # /observabilidad/resumen y /llamadas
├── evals/
│   ├── casos.ts                 # los casos (políticas, filtros, agentes, red team)
│   ├── revisar.ts               # comprobaciones con nombre para cada tipo de caso
│   ├── juez.ts                  # LLM como juez para criterios que no se revisan con reglas
│   └── ejecutar.ts              # corre los casos y arma el reporte
├── documentos/
│   ├── fragmentar.ts            # divide markdown por secciones
│   ├── documentos.service.ts    # indexar (embeddings + transacción) y buscar (pgvector)
│   ├── documentos.herramientas.ts # buscar_politicas para el asistente
│   ├── documentos.mcp.ts        # buscar_politicas por MCP
│   └── documentos.controller.ts # /documentos/buscar y /documentos/indexar
├── configurar-app.ts           # request id, cookie-parser, trust proxy, estrategia MCP (main.ts y tests)
├── mcp/
│   ├── mcp.module.ts            # transporte, estrategia y OAuth con GitHub
│   ├── mcp-http.controller.ts   # /mcp como controlador de Nest, con guard
│   └── mcp-acceso.guard.ts      # valida el token y asigna el rol "equipo"
├── salud/                       # GET /salud para la plataforma de deploy
├── colas/
│   └── colas.module.ts          # BullMQ: colas vectorizacion, tareas-agente y notificaciones
├── conversaciones/              # memoria del asistente (conversaciones y mensajes en Postgres)
├── tareas/                      # tareas en segundo plano: API, service y worker
├── common/
│   ├── acceso.service.ts        # clave del equipo (STAFF_API_KEY), comparación en tiempo constante
│   └── zod-validation.pipe.ts   # valida bodies con Zod
├── llm/
│   ├── llm.module.ts            # elige el proveedor según AI_PROVIDER (global)
│   ├── llm.service.ts           # única puerta hacia el modelo: generar, transmitir, conversar, extraer (con trazas)
│   ├── llm-error.filter.ts      # errores del proveedor → 502 / 429 / 504 claros
│   ├── embeddings.service.ts    # embed / embedMany con dimensión fija (768)
│   ├── embeddings-mock.ts       # embeddings de prueba (bolsa de palabras)
│   ├── uso.service.ts           # tokens por día y presupuesto diario
│   └── modelo-mock.ts           # modelo de prueba sin API key
├── asistente/
│   ├── asistente.controller.ts  # /asistente/preguntar, /stream, /buscar y /chat (con límite por IP)
│   ├── asistente.service.ts     # chat con memoria y aprobaciones; lo usan la API y los evals
│   ├── instrucciones.ts         # instrucciones del chat y del equipo
│   └── filtros.schema.ts        # schema Zod armado con los valores reales del catálogo
└── productos/
    ├── productos.module.ts      # módulo de dominio; exporta el service y las herramientas
    ├── productos.herramientas.ts # definiciones de herramientas (compartidas con MCP) + tools del AI SDK
    ├── producto.entity.ts       # entidad TypeORM
    ├── productos.seed.ts        # agrega el catálogo de demo que falte; backfill en segundo plano
    ├── productos-vectorizacion.service.ts # backfill, sincronización por eventos y búsqueda híbrida
    ├── productos.service.ts     # lógica de negocio (compartida), ajuste de stock atómico
    ├── productos.controller.ts  # API REST
    └── productos.mcp.ts         # las mismas capacidades como tools MCP
```

Versiones probadas: NestJS 12.6, @rekog/mcp-nest 2.1, MCP SDK 2.4, AI SDK 7.0, TypeORM 1.1, BullMQ 6, @rekog/mcp-nest-auth 2.1, @nestjs/throttler 6.8, Postgres 16 + pgvector 0.6, Redis 7 (probado con clientes MCP 1.x y 2.x).
