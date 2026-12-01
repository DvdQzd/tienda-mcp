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
