# 1.4 Recorrido por el proyecto

> Módulo 1 · Cuándo usar IA en un backend · 10 min · código: rama `modulo-01`

**Objetivo:** ubicarse en el código, dejarlo corriendo y ver por qué `ProductosService` se comparte entre REST y MCP.

## Antes de grabar
- Repo clonado y en la rama `inicio` (`git checkout inicio`). Node 24.15 o superior (también sirve 22.22.3+ o 26+; es lo que pide el CLI de Nest 12).
- No hace falta Docker (los productos están en memoria) ni `.env`: sin `.env` el proveedor es `mock`.
- Puerto 3000 libre. Internet para `npm install` y para el Inspector (se baja con `npx`).
- Dos terminales: una para el servidor y otra para `curl`.

## En pantalla
1. **Rama `inicio`**. Abrir `src/app.module.ts`: el controlador y el service se registran directo en `AppModule`. Abrir `src/productos/productos.service.ts`: 7 productos en memoria y tres métodos, `buscar`, `porSku` y `stockBajo`.
2. Cambiar de rama y ver qué trae el módulo:
   ```bash
   git checkout modulo-01
   npm install
   git diff --stat inicio..modulo-01
   ```
   Mencionar que `src/config/env.ts` lo vemos en la lección siguiente. En `productos.service.ts` cambia una sola línea: `normalizar` quita las tildes con `/\p{M}/gu` (cualquier marca diacrítica) en vez de un rango de caracteres invisibles que nadie puede leer.
3. `src/productos/productos.module.ts`: un módulo por dominio. `controllers: [ProductosController, ProductosMcp]` y `exports: [ProductosService]`.
4. `src/productos/productos.mcp.ts`: tres tools (`buscar_productos`, `consultar_stock`, `productos_stock_bajo`), cada una con su schema Zod y llamando al **mismo** método del service que usa el controlador REST. Mostrar que `consultar_stock` devuelve `isError: true` cuando el SKU no existe.
5. `src/app.module.ts`: `McpStrategy` con `StreamableHttpTransport` (expone `/mcp`). `src/main.ts`: `setHttpAdapter`, `connectMicroservice` y `startAllMicroservices()` **antes** de `listen`: REST y MCP en el mismo puerto.
6. Levantar:
   ```bash
   npm run start:dev
   ```
   Esperado:
   ```
   API REST: http://localhost:3000/productos
   MCP:      http://localhost:3000/mcp
   IA:       mock
   ```
7. Segunda terminal, la puerta REST:
   ```bash
   curl localhost:3000/productos/stock-bajo
   curl -G localhost:3000/productos --data-urlencode "q=polerón gris"
   ```
   El primero devuelve `POL-BLA-M` (0), `PLN-GRI-L` (2) y `POL-NEG-M` (3), del más escaso al menos escaso. El segundo, `PLN-GRI-L` y `PLN-GRI-XL` (`--data-urlencode` se encarga de la tilde y el espacio).
8. La puerta MCP: `npm run inspector`, abrir la URL que imprime la terminal (ya trae el token del Inspector), elegir transporte *Streamable HTTP*, URL `http://localhost:3000/mcp` y conectar.
   - *List Tools* → aparecen las tres.
   - `productos_stock_bajo` con `umbral` 5 → los mismos tres productos que entregó el curl.
   - `consultar_stock` con `sku` `NO-EXISTE` → `isError: true` y el texto `No existe el SKU NO-EXISTE`.

## Decir sí o sí
- `ProductosModule` **exporta** su service para que otros módulos lo usen; en el módulo 3 el asistente importa `ProductosModule` para buscar en el catálogo. Las tres puertas usan la misma lógica, así que las reglas no se desincronizan.
- El servidor MCP viene del video gratuito y aquí es un **adelanto**: no tiene login, así que no lo expongas con un túnel salvo con datos de prueba. En el módulo 7 lo terminamos con OAuth de GitHub, roles y deploy.
- Las tools están marcadas `readOnlyHint: true`: por ahora el modelo solo puede leer.
- Si cambias de rama después de instalar, vuelve a correr `npm install`: cada rama puede traer dependencias nuevas.

## Cierre
- `npm run build` termina sin errores y los dos `curl` responden como arriba.
- Puente: «Funciona con `mock`. Antes de conectar un proveedor real, hagamos que una configuración mala no llegue a producción».

## A fondo

### `ProductosModule` y la inyección de dependencias

En `inicio`, `AppModule` registraba el controlador y el service directo. En `modulo-01` eso pasa a `ProductosModule`:

```ts
@Module({
  controllers: [ProductosController, ProductosMcp],
  providers: [ProductosService],
  exports: [ProductosService],
})
export class ProductosModule {}
```

- `providers` le dice a Nest "crea un `ProductosService`". Por defecto es un singleton: una sola instancia para todo el módulo.
- `controllers` recibe las clases que reciben pedidos. Ahí van las dos puertas, y las dos reciben **la misma instancia** del service por el constructor.
- `exports` hace visible el service a cualquier módulo que importe `ProductosModule`. Sin esa línea, el asistente del módulo 3 fallaría al arrancar con un error de Nest del tipo `Nest can't resolve dependencies of ...`.

### Cómo se vuelve tool un método

`ProductosMcp` está en `controllers` porque `@McpController()` es, por dentro, el `@Controller()` de Nest más metadatos de MCP. Y `@Tool({...})` aplica el `@MessagePattern` de `@nestjs/microservices`, con el patrón `{ mcp: 'tool', name: 'consultar_stock' }`. Para Nest, cada tool es un handler de mensajes, como en cualquier microservicio. Por eso los parámetros llegan con `@Payload()`, también de `@nestjs/microservices`.

Ojo: el tipo de `@Payload() { umbral }: { umbral: number }` lo escribes a mano. TypeScript no lo deduce del schema de Zod. Si cambias el schema y olvidas el tipo, compila igual.

### REST y MCP en el mismo puerto: la app híbrida

`main.ts` arma lo que Nest llama una aplicación híbrida: una app HTTP con un "microservicio" conectado.

1. `mcp.setHttpAdapter(app.getHttpAdapter())` le pasa a la estrategia el Express que creó Nest. Sin esto falla con `StreamableHttpTransport requires an HTTP adapter to self-mount`.
2. `app.connectMicroservice({ strategy: mcp })` crea el microservicio en el mismo contenedor de dependencias. Nest busca los handlers cuyo transporte coincide con el de la estrategia y se los entrega. Esas son las tres tools.
3. `await app.startAllMicroservices()` llama a `mcp.listen()`. La estrategia lee los metadatos de cada `@Tool` y el transporte registra `POST`, `GET` y `DELETE /mcp` directo en Express.
4. `await app.listen(port)` inicializa la app HTTP. Entre otras cosas registra el manejador de 404 de Nest.

El orden importa por el paso 4. Si montas `/mcp` después de `listen`, la ruta queda detrás del 404 y todo `POST /mcp` responde `Cannot POST /mcp`.

Un detalle que vuelve en el módulo 7: estas rutas se montan directo en Express, fuera del pipeline de Nest. No pasan por guards ni middlewares. Por eso, para poner login, el módulo 7 mueve `/mcp` a un controlador normal de Nest con `@UseGuards`.

### Qué viaja por `/mcp`

`new StreamableHttpTransport()` sin opciones usa el endpoint `/mcp` y modo **stateless**: cada `POST` crea un servidor MCP nuevo, lo responde y lo cierra. No hay sesión ni memoria entre pedidos. La respuesta llega como un JSON normal, no como stream SSE. Un `GET /mcp` responde `405` con `Method not allowed in stateless mode`.

Los mensajes son JSON-RPC 2.0. Un `tools/list` devuelve, por cada tool, su `name`, `description`, `annotations` y un `inputSchema` en JSON Schema que la librería genera desde Zod con `z.toJSONSchema`. Para `productos_stock_bajo` queda así:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "umbral": {
      "default": 5,
      "description": "Unidades máximas",
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991
    }
  }
}
```

`umbral` no aparece en `required` porque tiene valor por defecto. En cambio, el schema de `consultar_stock` trae `"required": ["sku"]`. El modelo del cliente lee estos schemas y las `description` para decidir qué llamar y con qué.

Un `tools/call` lleva el nombre y los argumentos. Así lo podrías probar con curl (no lo ejecuté para este guion; está armado desde el código de la librería):

```bash
curl -s -X POST localhost:3000/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"consultar_stock","arguments":{"sku":"NO-EXISTE"}}}'
```

Y la respuesta esperada, con el texto que arma `consultarStock`:

```json
{ "jsonrpc": "2.0", "id": 1, "result": { "content": [{ "type": "text", "text": "No existe el SKU NO-EXISTE" }], "isError": true } }
```

Antes de llamar tu método, `@rekog/mcp-nest` valida los argumentos con el schema de Zod y reemplaza los argumentos por el resultado. Por eso `stockBajo` recibe `umbral: 5` si el cliente no lo manda, y las claves que el schema no declara se descartan.

### Dos generaciones del protocolo en el mismo endpoint

El SDK instalado habla dos "eras" de MCP, y la librería atiende las dos en `/mcp`:

- **La clásica** (versiones `2024-11-05` a `2025-11-25`): el cliente abre con `initialize`, el servidor responde sus capacidades y después vienen `tools/list` y `tools/call`.
- **La revisión `2026-07-28`**: ya no hay sesiones ni `initialize`. Cada pedido lleva su versión en el header `MCP-Protocol-Version` y en el `_meta` del cuerpo, más los headers `Mcp-Method` y `Mcp-Name`.

La librería mira cada `POST` y lo manda al código que corresponde. Para ti no cambia nada: tus tools son las mismas. Qué era usa el Inspector o Claude Code depende de su versión; no lo verifiqué.

Al conectarse, el Inspector también muestra pestañas de resources y prompts vacías. La librería anuncia `tools`, `resources` y `prompts` aunque no haya ninguno, para poder agregar capacidades en tiempo de ejecución.

### Los dos tipos de error de una tool

La especificación separa dos casos:

- **Error de protocolo**: un error JSON-RPC, sin `result`. Por ejemplo, llamar a una tool que no existe da el código `-32602` y el mensaje `Unknown tool: ...`.
- **Error de ejecución**: un `result` normal con `isError: true` y un texto. El cliente se lo pasa al modelo para que corrija y reintente.

Argumentos inválidos caen en el segundo caso. Si mandas `umbral: "5"` (texto), recibes `isError: true` con `Invalid parameters: [umbral]: Invalid input: expected number, received string`.

### Por qué `consultarStock` atrapa el `NotFoundException`

`porSku` lanza `NotFoundException`, una excepción HTTP de Nest. Pero las tools corren en el pipeline de microservicios, y su filtro de excepciones solo respeta `RpcException`. Cualquier otra la reemplaza por `Internal server error` para no filtrar detalles internos.

Sin el `try/catch`, el modelo recibiría `isError: true` con `Internal server error`. No sabría que el problema es el SKU, así que no podría corregirlo. Con el `try/catch`, recibe `No existe el SKU NO-EXISTE` y puede buscar el SKU correcto con `buscar_productos`.

### `readOnlyHint` es una pista, no un permiso

`annotations: { readOnlyHint: true }` le avisa al cliente que la tool no modifica nada. Un cliente puede usarlo para no pedir confirmación. Pero la especificación dice que los clientes deben tratar las anotaciones como no confiables, salvo que vengan de un servidor confiable. La seguridad real está en no exponer tools de escritura, o en protegerlas con login y roles (módulo 7).

### La puerta REST no valida igual

Compara con el controlador: `GET /productos/stock-bajo?umbral=abc` hace `Number('abc')`, que da `NaN`. Ninguna comparación con `NaN` es verdadera, así que responde `[]` sin error. En MCP el mismo error lo frena Zod. Es una diferencia real entre las dos puertas de esta rama, no un descuido del service.

### Errores típicos

- **`npm install` avisa `EBADENGINE`**: tu Node es anterior a lo que piden las dependencias del CLI de Nest 12 (`@nestjs/schematics` declara `^22.22.3 || ^24.15.0 || >=26.0.0`). Actualiza Node.
- **`406` con `Not Acceptable: Client must accept both application/json and text/event-stream`**: probaste con curl sin el header `accept` de arriba.
- **`405` al abrir `http://localhost:3000/mcp` en el navegador**: el navegador hace `GET`, y en modo stateless solo se usa `POST`. El servidor está bien.
- **`Cannot POST /mcp`**: `startAllMicroservices()` quedó después de `listen()`.
- **La tool no aparece en *List Tools***: la clase no está en `controllers` de un módulo importado, o le falta `@McpController()`.

### Para leer más

- https://modelcontextprotocol.io/specification/2025-11-25/server/tools
- https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
- https://docs.nestjs.com/faq/hybrid-application
- https://github.com/rekog-labs/MCP-Nest
