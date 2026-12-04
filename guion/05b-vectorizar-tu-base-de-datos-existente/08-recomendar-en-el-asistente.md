# 5b.8 Recomendar en el asistente

> Módulo 5b · Vectorizar tu base de datos existente · 8 min · código: rama `modulo-05b`

**Objetivo:** exponer `buscar()` como la herramienta `recomendar_productos`, una sola definición para el asistente (AI SDK) y para el servidor MCP.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.7.
- `docker compose up -d` y `npm run start:dev`.
- Parte 1 (MCP Inspector) funciona con `.env` en mock. Parte 2 (chat) necesita un modelo real: `AI_PROVIDER`, `AI_MODEL` y su API key. Los embeddings pueden seguir en mock.
- Abiertos: `src/productos/productos.herramientas.ts` y `src/productos/productos.mcp.ts`.

## En pantalla
1. En `DEFINICIONES` (`productos.herramientas.ts`), agregar `recomendar_productos`:
   - Descripción: "Recomienda productos por lo que la persona busca o necesita, aunque no use las palabras del catálogo (por ejemplo "algo abrigado para el sur", "para correr", "un regalo para alguien que ama la montaña")…".
   - Schema: `necesidad` (texto, mínimo 3), `talla` opcional ("Solo si la persona la dijo"), `precioMaxClp` opcional, `soloConStock` con default `true`.
2. En `ProductosHerramientas`: inyectar `ProductosVectorizacion` y agregar la tool en el bloque de **lectura**:
   ```ts
   execute: async ({ necesidad, ...filtros }) => this.vectorizacion.buscar(necesidad, filtros),
   ```
3. En `ProductosMcp`: el mismo `@Tool` con `DEFINICIONES.recomendar_productos` y `annotations: { readOnlyHint: true }`, devolviendo `json(await this.vectorizacion.buscar(necesidad, filtros))`.
4. Parte 1: `npm run inspector`, transporte *Streamable HTTP*, URL `http://localhost:3000/mcp`. En *Tools* aparece `recomendar_productos`. Llamarla:
   - `necesidad: "un regalo para alguien que ama la montaña"` → la primera línea es **Polera estampada Cordillera**, con sus tallas y colores con stock.
   - `necesidad: "zapatillas"` → `[]`.
   - `necesidad: "ropa fresca para la playa"`, `talla: "M"` → aparece la Polera de lino, solo con opciones en M.
5. Parte 2, con modelo real:
   ```bash
   curl -s -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"Busco algo abrigado para el invierno, talla L, por menos de 30 lucas"}'
   ```
   En la respuesta, `pasos` muestra `herramienta: "recomendar_productos"` y su `entrada`: `necesidad` en texto y, como filtros, `talla: "L"` y `precioMaxClp: 30000`. En el log de la app: `tool recomendar_productos ok`. (El modelo decide: si llama otra herramienta, repetir la toma.)

## Decir sí o sí
- La descripción de la herramienta le explica al modelo cuándo usarla en vez de `buscar_productos`: cuando la persona describe lo que necesita en lugar de nombrar el producto.
- El modelo separa la necesidad (texto libre, va al vector) de los filtros (talla y precio, van al `WHERE`). Lo exacto nunca queda en manos del vector.
- La definición vive una sola vez en `DEFINICIONES`: el asistente y MCP no se pueden desincronizar.
- Es de solo lectura (`readOnlyHint: true`), así que está disponible para cualquiera, sin la clave del equipo.
- Con embeddings mock, los resultados del chat dependen de que se repitan palabras; con un proveedor real de embeddings la recomendación mejora mucho.

## Cierre
- `npx tsc --noEmit` sin errores y el Inspector devuelve la Polera estampada Cordillera para el regalo de montaña.
- "Funciona a mano. En la última lección lo dejamos amarrado con tests: que no se pague dos veces, que una caída se recupere y que un cambio de precio no gaste tokens."

## A fondo

### Una definición, dos salidas
`DEFINICIONES.recomendar_productos` tiene la descripción y el schema de Zod. Dos clases la usan:

- `ProductosHerramientas.paraAiSdk()` la convierte en un `tool()` del AI SDK para el chat.
- `ProductosMcp` la publica con `@Tool` para cualquier cliente MCP.

Las dos terminan en el mismo `this.vectorizacion.buscar(necesidad, filtros)`. Si cambias la descripción o agregas un filtro, cambias un solo lugar.

### Qué viaja en el chat (AI SDK)
1. El AI SDK convierte el schema de Zod a JSON Schema y lo manda al proveedor, junto con el nombre y la descripción de cada herramienta.
2. El modelo lee la pregunta ("algo abrigado para el invierno, talla L, por menos de 30 lucas") y decide responder con una llamada a herramienta: nombre `recomendar_productos` y un input JSON, por ejemplo `{ "necesidad": "algo abrigado para el invierno", "talla": "L", "precioMaxClp": 30000 }`.
3. El AI SDK valida ese input con el mismo schema de Zod. Ahí se aplica el default: `soloConStock` llega como `true` aunque el modelo no lo haya mandado.
4. Corre `execute`, que separa `necesidad` del resto con `{ necesidad, ...filtros }`.
5. El resultado (un arreglo de `LineaRecomendada`) vuelve al modelo como resultado de herramienta. En la versión instalada, si el resultado no es string, el AI SDK lo manda como `{ type: 'json', value }` (`createToolModelOutput`).
6. El modelo redacta la respuesta con esos datos. El loop se corta por `stopWhen: stepCountIs(maxPasos)` en `LlmService`.

`LlmService` arma `pasos` con cada llamada (`herramienta`, `entrada`, `ok`) y registra `tool recomendar_productos ok`. Eso es lo que ves en la respuesta y en el log.

### Qué viaja en MCP
1. El cliente (por ejemplo, el Inspector) manda `tools/list`. `@rekog/mcp-nest` convierte el schema con `z.toJSONSchema` (draft 2020-12, modo input) y lo devuelve como `inputSchema`. Como `soloConStock` tiene default, aparece con `"default": true` y no queda como requerido.
2. El cliente manda `tools/call` con `name` y `arguments`.
3. `mcp-nest` valida con `schema.safeParse()`. Si falla (por ejemplo, `necesidad: "ab"`, menos de 3 caracteres), no lanza un error de protocolo: responde un resultado con `isError: true` y el texto `Invalid parameters: ...`. Así el modelo puede leer el error y corregir.
4. Si pasa, llama al método con los argumentos ya parseados (con defaults) y `json()` devuelve `{ content: [{ type: 'text', text: <JSON con sangría> }] }`.

`annotations: { readOnlyHint: true }` le dice al cliente que la herramienta no cambia nada. Es una pista, no una garantía: la especificación de MCP dice que los clientes deben tratar las anotaciones como no confiables si el servidor no es de confianza. La protección real es que el método solo lee.

### La descripción es parte del código
El modelo elige herramienta leyendo descripciones. `buscar_productos` dice que busca por nombre, color, talla, categoría o SKU. `recomendar_productos` dice "por lo que la persona busca o necesita, aunque no use las palabras del catálogo", con ejemplos. Esa diferencia es la que hace que "un regalo para alguien que ama la montaña" vaya a la búsqueda por significado.

El `.describe('Solo si la persona la dijo')` de `talla` importa más de lo que parece. Los filtros son duros: si el modelo inventa `talla: "M"` porque le parece razonable, el `WHERE` deja fuera todo lo demás sin avisar. Mejor sin filtro que con un filtro inventado.

### Por qué la necesidad va al vector y los filtros al `WHERE`
Es la misma división de la 5b.2 y la 5b.7, ahora hecha por el modelo. El modelo es bueno para entender "30 lucas" y convertirlo en `precioMaxClp: 30000`. El vector es bueno para "abrigado". Ninguno de los dos es bueno para garantizar que la talla sea L: eso lo hace SQL.

### Cuánto pesa el resultado
Todo lo que devuelve una herramienta entra al contexto del modelo y se paga en tokens. `buscar()` devuelve como máximo 3 líneas (`maxLineas = 3`), cada una con nombre, descripción, precio, distancia y sus opciones. Devolver 40 SKU sueltos costaría varias veces más y le haría el trabajo más difícil al modelo.

### Detalles del código que conviene notar
- `FiltrosRecomendacion` tiene `categoria`, pero el schema de la herramienta no la expone. El modelo no puede filtrar por categoría; `buscar()` lo soporta por si lo agregas.
- En `ProductosMcp`, el tipo del payload está escrito a mano (`{ necesidad: string; talla?: ...; ... }`). Si agregas un campo al schema y no al tipo, TypeScript no te avisa. `z.infer<typeof DEFINICIONES.recomendar_productos.schema>` lo mantendría sincronizado.
- La herramienta está en el bloque de lectura de `paraAiSdk()`, así que está disponible aunque `puedeEscribir` sea `false`.

### Errores típicos
- **La herramienta no aparece en el Inspector**: la app no se reinició, o el método no tiene `@Tool`. Revisa que `ProductosMcp` esté en `controllers` de `ProductosModule`.
- **`Invalid parameters: [necesidad]: ...`** con `isError: true`: el input no cumple el schema.
- **El modelo llama a `buscar_productos` en vez de `recomendar_productos`**: la decisión es del modelo. Mejora las descripciones antes de pensar en forzarla.
- **Respuestas pobres con embeddings mock**: el mock solo acerca textos que comparten palabras. Con "para correr" encuentra la dry-fit porque su descripción dice "correr"; con "para hacer ejercicio" devuelve `[]`, porque ninguna descripción tiene la raíz "ejerc". (Lo comprobé con la misma función del mock, fuera de la base.)

### Para leer más
- https://ai-sdk.dev/docs/foundations/tools
- https://modelcontextprotocol.io/specification/2025-06-18/server/tools
