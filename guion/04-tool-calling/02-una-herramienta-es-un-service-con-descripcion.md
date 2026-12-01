# 4.2 Una herramienta es un service con descripción

> Módulo 4 · Tool calling · 10 min · código: rama `modulo-04`

**Objetivo:** definir las herramientas de lectura una sola vez y usarlas en el asistente (AI SDK) y en MCP.

## Antes de grabar
- Estado de partida: rama `modulo-03`.
- `.env` con `mock` basta (esta lección no llama al modelo).
- Abiertos: `src/productos/productos.mcp.ts` y `src/productos/productos.module.ts`.
- Para el paso 7 (opcional): `npm run start:dev` corriendo en otra terminal.

## En pantalla
1. En `productos.mcp.ts`, mostrar que cada `@Tool` ya tiene descripción y schema Zod escritos a mano. Esa es la parte que vamos a compartir.
2. Crear `src/productos/productos.herramientas.ts` con `DEFINICIONES`: mover la `descripcion` y el `schema` de `buscar_productos`, `consultar_stock` y `productos_stock_bajo` desde el controlador MCP (sin cambiarles una coma). `ajustar_stock` llega en 4.7.
   ```ts
   export const DEFINICIONES = {
     buscar_productos: { descripcion: '...', schema: z.object({ texto: z.string().optional().describe('...') }) },
     consultar_stock: { descripcion: '...', schema: z.object({ sku: z.string().describe('...') }) },
     productos_stock_bajo: { descripcion: '...', schema: z.object({ umbral: z.number().int().min(0).default(5).describe('...') }) },
   } as const;
   ```
3. En el mismo archivo, la clase `ProductosHerramientas` (`@Injectable`, recibe `ProductosService`) con `paraAiSdk()`, que arma cada herramienta con `tool({ description, inputSchema, execute })`:
   ```ts
   consultar_stock: tool({
     description: DEFINICIONES.consultar_stock.descripcion,
     inputSchema: DEFINICIONES.consultar_stock.schema,
     execute: async ({ sku }) => this.productos.porSku(sku),
   }),
   ```
   Por ahora devuelve las tres de lectura. El parámetro `{ puedeEscribir }` se agrega en 4.7.
4. `productos.module.ts`: agregar `ProductosHerramientas` a `providers` y a `exports` (el módulo del asistente la va a inyectar).
5. Volver a `productos.mcp.ts`: reemplazar cada `description` y `parameters` por `DEFINICIONES.<nombre>.descripcion` y `.schema`, y borrar el `import { z }`.
6. Compilar: `npx tsc --noEmit` (sin salida = sin errores).
7. Opcional: `npm run inspector` y listar las tools en `http://localhost:3000/mcp`. Mismas tres, mismas descripciones: MCP no se rompió.

## Decir sí o sí
- Una sola fuente de verdad para el asistente y MCP: si cambias una descripción, cambia en los dos.
- La descripción es un prompt: el modelo elige la herramienta y arma la entrada leyéndola. Lo mismo con cada `.describe()`, que viaja en el JSON Schema. Escríbelas pensando en el modelo: qué hace, cuándo usarla y un ejemplo.
- El `execute` solo llama al service: la lógica no se duplica. REST, MCP y el asistente son tres puertas al mismo `ProductosService`.

## Cierre
- `npx tsc --noEmit` sin errores.
- "Ya tenemos herramientas, pero nadie se las pasa al modelo. En la siguiente lección armamos el loop."
