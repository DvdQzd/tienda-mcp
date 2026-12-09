# 3 Las tres tools

> Video gratis · Tu API NestJS como servidor MCP · 10 min · código: rama `video-mcp`

**Objetivo:** escribir tres tools que llaman a los métodos que ya existían en `ProductosService` y manejar bien sus errores.

## Antes de grabar
- Seguir con el código de la parte 2 (todavía no compila: falta este archivo).
- Láminas listas: `anatomia-tool`, `tres-tools`, `que-viaja` y `dos-errores`.

## En pantalla
1. Crear `src/productos/productos.mcp.ts` con la clase vacía:
   ```ts
   import { NotFoundException } from '@nestjs/common';
   import { Payload } from '@nestjs/microservices';
   import { McpController, Tool } from '@rekog/mcp-nest';
   import { z } from 'zod';
   import { ProductosService } from './productos.service';

   // Las mismas capacidades de la API, ahora como herramientas para un modelo de IA.
   // Reutiliza el mismo ProductosService: cero lógica duplicada.
   @McpController()
   export class ProductosMcp {
     constructor(private readonly productos: ProductosService) {}
   }

   function json(data: unknown) {
     return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
   }
   ```
   `json` arma la respuesta en el formato de MCP: una lista de contenidos, aquí un solo texto con el JSON.
2. Lámina `anatomia-tool`. Escribir la primera tool, la más simple, dentro de la clase:
   ```ts
   @Tool({
     name: 'productos_stock_bajo',
     description:
       'Lista los productos con stock igual o menor al umbral, del más escaso al menos escaso.',
     parameters: z.object({
       umbral: z.number().int().min(0).default(5).describe('Unidades máximas'),
     }),
     annotations: { readOnlyHint: true },
   })
   stockBajo(@Payload() { umbral }: { umbral: number }) {
     return json(this.productos.stockBajo(umbral));
   }
   ```
   Recorrer las cuatro partes: nombre, descripción, schema y anotación. El método solo llama a `stockBajo` del service.
3. La segunda, `buscar_productos`, con un parámetro opcional:
   ```ts
   @Tool({
     name: 'buscar_productos',
     description:
       'Busca productos de la tienda por nombre, color, talla, categoría o SKU. ' +
       'Sin texto devuelve el catálogo completo. Precios en pesos chilenos (CLP).',
     parameters: z.object({
       texto: z
         .string()
         .optional()
         .describe('Texto a buscar, por ejemplo "polerón gris" o "negro"'),
     }),
     annotations: { readOnlyHint: true },
   })
   buscarProductos(@Payload() { texto }: { texto?: string }) {
     return json(this.productos.buscar(texto));
   }
   ```
4. La tercera, `consultar_stock`, la única que puede fallar:
   ```ts
   @Tool({
     name: 'consultar_stock',
     description: 'Devuelve el stock y precio de un producto por su SKU exacto.',
     parameters: z.object({
       sku: z.string().describe('SKU del producto, por ejemplo "POL-NEG-M"'),
     }),
     annotations: { readOnlyHint: true },
   })
   consultarStock(@Payload() { sku }: { sku: string }) {
     try {
       return json(this.productos.porSku(sku));
     } catch (error) {
       if (error instanceof NotFoundException) {
         // isError le dice al modelo que la llamada falló, para que pueda corregir el SKU.
         return { content: [{ type: 'text', text: error.message }], isError: true };
       }
       throw error;
     }
   }
   ```
5. Lámina `tres-tools`: tres tools, tres métodos que ya existían.
6. Levantar:
   ```bash
   npm run start:dev
   ```
   Esperado, entre las líneas del log y al final:
   ```
   [McpStrategy] MCP streamable-http transport mounted at /mcp (stateless)
   ...
   API REST: http://localhost:3000/productos
   MCP:      http://localhost:3000/mcp
   ```
7. Segunda terminal, la puerta REST sigue igual:
   ```bash
   curl localhost:3000/productos/stock-bajo
   ```
   Los mismos tres productos que en la parte 1.
8. Lámina `que-viaja`: `tools/list` para descubrir y `tools/call` para ejecutar. Un `GET /mcp` responde 405, y eso es lo esperado.
9. Lámina `dos-errores`: error de protocolo y error de ejecución.

## Decir sí o sí
- Cada tool tiene cuatro partes: un **nombre**, una **descripción** que lee el modelo, un **schema de Zod** para los argumentos y **anotaciones**.
- La descripción es para el modelo: con ella decide cuándo llamar la tool. Escríbela como se la explicarías a una persona nueva.
- La librería valida los argumentos con Zod antes de llamar al método. Si el cliente no manda `umbral`, el método recibe 5.
- El tipo de `@Payload()` se escribe a mano: TypeScript no lo saca del schema.
- `consultar_stock` atrapa el `NotFoundException` y responde `isError: true` con el texto del error. Sin eso, el modelo solo vería «Internal server error» y no sabría que el problema es el SKU.
- `readOnlyHint: true` le dice al cliente que la tool no cambia nada. Es una pista, no una barrera.

## Cierre
- `npm run build` termina sin errores. El código queda igual al de la rama `video-mcp` (`git diff video-mcp -- src` no muestra nada).
- Puente: «Ya tenemos tres tools. Veamos qué ve un cliente MCP cuando se conecta».

## A fondo

### `@McpController` y `@Tool`

`@McpController()` marca la clase como controlador de la librería. Por eso va en `controllers` del módulo, junto a `ProductosController`, y recibe `ProductosService` por constructor como cualquier clase de Nest.

`@Tool({...})` registra el método como tool. Cuando un cliente pide `tools/list`, la librería recorre las tools registradas y responde con su `name`, `description`, `annotations` y un `inputSchema` en JSON Schema generado desde el schema de Zod. Así se ve `productos_stock_bajo` en esa respuesta:

```json
{
  "name": "productos_stock_bajo",
  "description": "Lista los productos con stock igual o menor al umbral, del más escaso al menos escaso.",
  "annotations": { "readOnlyHint": true },
  "inputSchema": {
    "type": "object",
    "properties": {
      "umbral": { "default": 5, "description": "Unidades máximas", "type": "integer", "minimum": 0, "maximum": 9007199254740991 }
    }
  }
}
```

`umbral` no aparece en `required` porque tiene valor por defecto. En `consultar_stock`, en cambio, `sku` sí es requerido. Ese `maximum` raro es el entero más grande que JavaScript representa con exactitud: Zod lo agrega por `.int()`.

### Qué devuelve una tool

Una tool devuelve un objeto con `content`: una lista de bloques. Aquí siempre es un bloque `text` con el JSON del service, formateado con dos espacios. El modelo lee ese texto. Podríamos devolver otros tipos (imágenes, enlaces a recursos), pero para datos de un catálogo un texto con JSON basta.

### Los dos tipos de error

La especificación de MCP separa dos casos:

- **Error de protocolo:** el pedido no se puede atender. La respuesta trae `error` en vez de `result`. Por ejemplo, llamar a una tool que no existe:
  ```json
  {"jsonrpc":"2.0","id":5,"error":{"code":-32602,"message":"Unknown tool: no_existe"}}
  ```
- **Error de ejecución:** la tool corrió y falló. La respuesta trae `result` con `isError: true` y un texto que el modelo puede leer para corregir y reintentar:
  ```json
  {"result":{"content":[{"type":"text","text":"No existe el SKU NO-EXISTE"}],"isError":true},"jsonrpc":"2.0","id":4}
  ```

Los argumentos inválidos son un caso intermedio. La especificación los lista entre los errores de protocolo, pero esta librería los responde como error de ejecución, con el mensaje de Zod en inglés:

```json
{"result":{"content":[{"type":"text","text":"Invalid parameters: [umbral]: Invalid input: expected number, received string"}],"isError":true},"jsonrpc":"2.0","id":6}
```

Para el modelo es mejor así: lee el mensaje y corrige el argumento.

### Por qué el `try/catch` en `consultar_stock`

Las tools corren en el pipeline de microservicios de Nest, no en el HTTP. Una excepción que se escapa del método llega al cliente como `isError: true` con el texto genérico «Internal server error». Se probó quitando el `try/catch`: con `sku` `NO-EXISTE` la respuesta fue exactamente esa. El modelo no tendría cómo saber que el SKU estaba mal.

Por eso el método atrapa el `NotFoundException` que lanza `porSku` y devuelve su mensaje. Cualquier otro error se vuelve a lanzar: no queremos esconder fallas inesperadas como si fueran del usuario.

### `readOnlyHint` no protege nada

Las anotaciones son pistas para el cliente: un cliente puede, por ejemplo, no pedir confirmación antes de llamar una tool de solo lectura. La especificación pide a los clientes tratarlas como no confiables si el servidor no es de confianza. Lo que de verdad protege es que el servidor no tenga ninguna tool que escriba. Las tools de escritura llegan en el curso, con login y roles.

### Para leer más
- [Especificación de MCP: tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)
- [@rekog/mcp-nest en GitHub](https://github.com/rekog-labs/MCP-Nest)
