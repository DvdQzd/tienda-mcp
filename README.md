# tienda-mcp

API NestJS de una tienda (poleras y polerones) expuesta **al mismo tiempo** como API REST y como servidor MCP, usando [`@rekog/mcp-nest`](https://github.com/rekog-labs/MCP-Nest).

Este repo acompaña el curso NestJS + IA y agentes. Cada módulo termina en su propia rama (`modulo-01`, `modulo-02`, ...). La rama `inicio`, solo con la API REST, es el punto de partida del video gratuito de MCP.

La idea: el mismo `ProductosService` alimenta el controlador REST de siempre y las herramientas MCP. No se duplica lógica.

## Requisitos

- Node.js 24.15 o superior (también sirve 22.22.3+ o 26+). Es lo que exige el CLI de Nest 12; con una versión anterior, `npm install` avisa `EBADENGINE`.

## Correr

```bash
npm install
cp .env.example .env   # opcional: sin .env usa el modelo de prueba (mock)
npm run start:dev
```

La configuración se valida al arrancar (`src/config/env.ts`). Si eliges un proveedor real (`AI_PROVIDER=anthropic`, `openai` o `google`), la app no levanta hasta que definas `AI_MODEL` y la API key de ese proveedor.

- REST: http://localhost:3000/productos
- MCP: http://localhost:3000/mcp (Streamable HTTP, sin sesión)

## Asistente con IA

| Endpoint | Qué hace |
| --- | --- |
| `POST /asistente/preguntar` | Respuesta completa: `{ "respuesta": "...", "uso": { "entrada": 37, "salida": 14 } }` |
| `POST /asistente/stream` | La misma respuesta en streaming (texto plano, por partes) |
| `POST /asistente/chat` | El asistente con herramientas: consulta el catálogo y el stock por su cuenta y responde. Devuelve también los `pasos` (qué herramientas usó) |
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

En `/chat`, el modelo puede encadenar hasta 5 pasos (modelo → herramienta → modelo). Si una herramienta falla (por ejemplo, un SKU que no existe), el error vuelve al modelo para que corrija. Con el header `x-staff-key` igual a `STAFF_API_KEY`, el asistente recibe además la herramienta `ajustar_stock`; sin la clave, el modelo ni siquiera sabe que existe.

```bash
curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -d '{"pregunta":"¿Qué polerones grises tienen en L?"}'
curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -H "x-staff-key: $STAFF_API_KEY" -d '{"pregunta":"Llegaron 10 poleras negras M"}'
```

El modelo se elige con `AI_PROVIDER` y `AI_MODEL` (Vercel AI SDK). Si el proveedor rechaza la API key, la API responde `502` con un mensaje claro, también en streaming si falla antes del primer texto.

## Tests

```bash
npm test
```

Usan un modelo falso del AI SDK (`ai/test`): no llaman a ninguna API ni gastan tokens.

## Herramientas MCP

| Tool | Qué hace |
| --- | --- |
| `buscar_productos` | Busca por nombre, color, talla, categoría o SKU (`texto` opcional) |
| `consultar_stock` | Stock y precio de un SKU exacto; devuelve `isError` si no existe |
| `productos_stock_bajo` | Productos con stock ≤ `umbral` (por defecto 5) |

Todas están marcadas como de solo lectura (`readOnlyHint: true`).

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

Claude necesita una URL pública HTTPS. Para el demo, un túnel temporal:

```bash
cloudflared tunnel --url http://localhost:3000
```

Agrega `https://<subdominio>.trycloudflare.com/mcp` como conector personalizado en la configuración de conectores de Claude. Los conectores personalizados requieren un plan pago.

> **Ojo:** este demo no tiene autenticación. Cualquiera con la URL del túnel puede llamar las tools. Úsalo solo con datos de prueba y cierra el túnel al terminar. La autenticación (OAuth con GitHub) llega en el módulo 7.

## Estructura

```
src/
├── main.ts                      # REST + MCP en el mismo puerto
├── app.module.ts                # ConfigModule + McpStrategy con StreamableHttpTransport
├── config/
│   └── env.ts                   # variables de entorno validadas con Zod
├── common/
│   ├── acceso.service.ts        # clave del equipo (STAFF_API_KEY), comparación en tiempo constante
│   └── zod-validation.pipe.ts   # valida bodies con Zod
├── llm/
│   ├── llm.module.ts            # elige el proveedor según AI_PROVIDER (global)
│   ├── llm.service.ts           # única puerta hacia el modelo: generar y transmitir
│   ├── llm-error.filter.ts      # errores del proveedor → 502 / 429 / 504 claros
│   └── modelo-mock.ts           # modelo de prueba sin API key
├── asistente/
│   ├── asistente.controller.ts  # /asistente/preguntar, /stream, /buscar y /chat
│   └── filtros.schema.ts        # schema Zod armado con los valores reales del catálogo
└── productos/
    ├── productos.module.ts      # módulo de dominio; exporta el service y las herramientas
    ├── productos.herramientas.ts # definiciones de herramientas (compartidas con MCP) + tools del AI SDK
    ├── productos.service.ts     # lógica de negocio (compartida)
    ├── productos.controller.ts  # API REST
    └── productos.mcp.ts         # las mismas capacidades como tools MCP
```

Versiones probadas: NestJS 12.6, @rekog/mcp-nest 2.1, MCP SDK 2.4, AI SDK 7.0 (probado con clientes MCP 1.x y 2.x).
