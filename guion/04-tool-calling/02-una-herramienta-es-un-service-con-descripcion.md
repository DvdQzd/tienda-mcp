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

## A fondo

### Qué hace realmente `tool()`
En el código del AI SDK (`@ai-sdk/provider-utils`), `tool()` es una función identidad:

```ts
export function tool(tool: any): any {
  return tool;
}
```

No registra nada ni transforma nada en ejecución. Existe por TypeScript: sus sobrecargas hacen que el tipo del parámetro de `execute` se infiera desde `inputSchema`. Por eso en `execute: async ({ sku }) => ...` el editor sabe que `sku` es `string`. Sin `tool()`, escribirías el objeto a mano y perderías esa inferencia.

Cada herramienta tiene tres partes con dueños distintos:
- `description` e `inputSchema` son para el **modelo**: viajan al proveedor en cada request.
- `execute` es para **tu proceso**: nunca sale de tu servidor.

### De Zod a JSON Schema
El proveedor no entiende Zod. El AI SDK convierte cada `inputSchema` a JSON Schema (draft-07) antes de mandarlo. Estos son los schemas reales que generan las definiciones del proyecto (los saqué con el mismo conversor del AI SDK):

```jsonc
// productos_stock_bajo
{ "type": "object",
  "properties": { "umbral": { "default": 5, "description": "Unidades máximas", "type": "integer",
                              "minimum": 0, "maximum": 9007199254740991 } },
  "additionalProperties": false }

// ajustar_stock (llega en 4.7), sin las descripciones
{ "type": "object",
  "properties": { "sku": { "type": "string" },
                  "cantidad": { "type": "integer", "minimum": -10000, "maximum": 10000 },
                  "motivo": { "type": "string", "minLength": 3, "maxLength": 200 } },
  "required": ["sku", "cantidad", "motivo"], "additionalProperties": false }
```

Tres cosas que se aprenden de ahí:
- `umbral` **no** está en `required`, porque tiene `.default(5)`. Si el modelo lo omite, el AI SDK valida con Zod, aplica el default y `execute` recibe `5`.
- `.int()` sin `.max()` aparece como `maximum: 9007199254740991` (el entero seguro más grande de JavaScript). Es ruido, pero inofensivo.
- `.refine((n) => n !== 0, ...)` y `.trim()` **no aparecen**. JSON Schema no puede expresar una función. El modelo no sabe que la cantidad no puede ser 0 hasta que manda un 0 y recibe el error de validación. Si una regla importa para acertar a la primera, repítela en el `.describe()` o en la descripción.

### Por qué la descripción importa tanto
El modelo elige la herramienta y arma la entrada con tres datos: nombre, descripción y schema. No tiene otra fuente. La guía de Anthropic sobre definir herramientas dice que una descripción detallada es, por lejos, lo que más influye en que el modelo use bien una herramienta.

Mira cómo trabaja cada frase de las descripciones reales:
- `consultar_stock`: "por su SKU **exacto**". Le avisa al modelo que no sirve para "polerón gris". Ante esa pregunta, conviene usar primero `buscar_productos`.
- `buscar_productos`: "Sin texto devuelve el catálogo completo". Le enseña cómo listar todo sin inventar un texto de búsqueda.
- "Precios en pesos chilenos (CLP)". Evita que responda en dólares o que confunda 12990 con 12,99.
- `.describe('SKU del producto, por ejemplo "POL-NEG-M"')`. El ejemplo le muestra el formato. Sin él, podría mandar "polera negra M" como SKU.

Una buena descripción responde: qué hace, cuándo usarla (y cuándo no), qué devuelve y cómo es cada parámetro, con un ejemplo. Una mala: "Obtiene datos de productos". Si dos herramientas se pisan ("buscar" y "listar" que hacen casi lo mismo), el modelo elige al azar entre ellas.

Las descripciones también son prompt en otro sentido: cuestan tokens en cada paso. Tres herramientas cortas no pesan; cincuenta herramientas largas sí. Para formatos difíciles, el AI SDK 7 acepta además `inputExamples` en `tool()` (no se usa en el proyecto).

### Una fuente de verdad, dos consumidores
`DEFINICIONES` es un objeto plano con `as const`. Lo consumen dos librerías distintas:
- El AI SDK, vía `tool({ description, inputSchema, execute })`.
- `@rekog/mcp-nest`, vía `@Tool({ name, description, parameters })`. Con el mismo schema Zod, la librería genera el JSON Schema de `tools/list` y valida los argumentos de cada `tools/call`. Si no cumplen, devuelve `isError: true` con "Invalid parameters: ...".

Lo que no se comparte: `annotations: { readOnlyHint: true }` es solo de MCP. Es una pista para el cliente, no una barrera: la especificación de MCP dice que el cliente debe tratar las anotaciones como no confiables si el servidor no es de confianza.

¿Por qué `ProductosHerramientas` es una clase `@Injectable` y no una constante como `DEFINICIONES`? Porque `execute` necesita `this.productos`, y eso lo entrega la inyección de dependencias de Nest. Las definiciones no dependen de nada; las herramientas ejecutables sí.

`paraAiSdk()` declara que devuelve `ToolSet`, el tipo genérico. Eso borra los nombres concretos: más adelante, en `conversar()`, `parte.toolName` es `string` y no la unión de los cuatro nombres. Es el precio de que `LlmService` no conozca el dominio.

### Errores típicos
- **Olvidar `exports: [ProductosHerramientas]`.** Nest falla al arrancar con algo como: `Nest can't resolve dependencies of the AsistenteController (LlmService, ProductosService, ?). Please make sure that the argument ProductosHerramientas at index [2] is available in the AsistenteModule module.`
- **Importar el service con `import type`.** La inyección necesita la clase en ejecución. Nest 12 lo detecta y sugiere cambiar `import type` por `import`.
- **Cambiar una descripción "solo para MCP".** Ahora cambia también en el asistente. Es lo que buscamos, pero vuelve a probar el chat después.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use
- https://zod.dev/json-schema
- https://modelcontextprotocol.io/specification/2025-11-25/server/tools
