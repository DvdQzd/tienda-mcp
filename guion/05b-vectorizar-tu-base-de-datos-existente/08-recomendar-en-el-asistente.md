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
