# 2 El servidor MCP

> Video gratis · Tu API NestJS como servidor MCP · 8 min · código: rama `video-mcp`

**Objetivo:** instalar la librería y montar `POST /mcp` en el mismo puerto que la API REST.

## Antes de grabar
- Seguir en la rama `inicio`, con el servidor detenido. Al final de la parte 3 el código queda igual a la rama `video-mcp`.
- Internet para `npm install`.
- Láminas listas: `que-agregamos` y `orden-main`.

## En pantalla
1. Lámina `que-agregamos`: tres archivos (`app.module.ts`, `main.ts` y `productos/productos.mcp.ts`) y las dependencias.
2. Instalar, con las versiones con que se probó el video:
   ```bash
   npm install @rekog/mcp-nest@2.1.0 @modelcontextprotocol/server@2.4.0 @modelcontextprotocol/core@2.4.0 @modelcontextprotocol/node@2.1.2 @nestjs/microservices@12.6.3 zod@4.6.7
   ```
   Esperado: `added 7 packages, and changed 1 package`, sin warnings.
3. En `src/app.module.ts`, crear la estrategia y registrar el futuro controlador MCP:
   ```ts
   import { Module } from '@nestjs/common';
   import { McpStrategy, StreamableHttpTransport } from '@rekog/mcp-nest';
   import { ProductosController } from './productos/productos.controller';
   import { ProductosMcp } from './productos/productos.mcp';
   import { ProductosService } from './productos/productos.service';

   // Toda la configuración MCP vive en la estrategia.
   export const mcp = new McpStrategy({
     name: 'tienda-mcp',
     version: '1.0.0',
     transports: [new StreamableHttpTransport()], // expone POST /mcp
   });

   @Module({
     controllers: [ProductosController, ProductosMcp],
     providers: [ProductosService],
   })
   export class AppModule {}
   ```
   El import de `ProductosMcp` no compila todavía: el archivo lo escribimos en la parte 3.
4. En `src/main.ts`, conectar la estrategia antes de `listen`:
   ```ts
   import 'reflect-metadata';
   import { NestFactory } from '@nestjs/core';
   import { AppModule, mcp } from './app.module';

   async function bootstrap() {
     const app = await NestFactory.create(AppModule);

     mcp.setHttpAdapter(app.getHttpAdapter());
     app.connectMicroservice({ strategy: mcp });
     await app.startAllMicroservices(); // primero monta /mcp...

     const port = Number(process.env.PORT ?? 3000);
     await app.listen(port); // ...y después escucha (REST + MCP en el mismo puerto)
     console.log(`API REST: http://localhost:${port}/productos`);
     console.log(`MCP:      http://localhost:${port}/mcp`);
   }
   void bootstrap();
   ```
5. Lámina `orden-main`: los cuatro pasos y por qué el orden importa.
6. En `package.json`, agregar el script del Inspector:
   ```json
   "inspector": "npx @modelcontextprotocol/inspector"
   ```

## Decir sí o sí
- `@rekog/mcp-nest` es la librería que conecta NestJS con el SDK oficial de MCP. Toda la configuración vive en `McpStrategy`: el nombre, la versión y el transporte.
- `StreamableHttpTransport` expone `POST /mcp` sin sesión: cada pedido es independiente.
- `startAllMicroservices()` va **antes** de `listen()`. Si lo pones después, `/mcp` responde 404.
- REST y MCP comparten el puerto 3000: es la misma app.

## Cierre
- Todavía no compila: falta `productos.mcp.ts`.
- Puente: «Ya tenemos la puerta. Ahora escribamos lo que hay detrás: las tools».

## A fondo

### Las seis dependencias

- `@rekog/mcp-nest`: los decoradores (`@McpController`, `@Tool`), la estrategia y los transportes.
- `@modelcontextprotocol/server`, `@modelcontextprotocol/core` y `@modelcontextprotocol/node`: el SDK oficial de MCP. Son dependencias *peer* de `@rekog/mcp-nest`: la librería las usa, pero las instala tu proyecto.
- `@nestjs/microservices`: la estrategia es un transporte de microservicios de Nest.
- `zod`: los schemas de los argumentos de cada tool.

Las versiones van fijas porque es lo que se probó. Hoy `npm install @rekog/mcp-nest` instala una versión más nueva (2.3.0 al 9 de diciembre de 2026); puede andar igual, pero no está probada con este video.

### Qué es una aplicación híbrida

Nest llama aplicación híbrida a una app HTTP con uno o más microservicios conectados. `app.connectMicroservice({ strategy: mcp })` conecta la estrategia MCP al mismo contenedor de dependencias de la app. Por eso `ProductosMcp` puede recibir `ProductosService` por constructor, igual que el controlador REST.

Para Nest, cada tool es un manejador de mensajes de ese microservicio. Por eso los argumentos llegan con `@Payload()`, el decorador de `@nestjs/microservices`, y no con `@Body()`.

### Por qué el orden importa

`mcp.setHttpAdapter(app.getHttpAdapter())` le pasa a la estrategia el Express que creó Nest. Al llamar `startAllMicroservices()`, la estrategia monta su ruta `POST /mcp` directo en ese Express. Después, `listen()` termina de inicializar la app y registra el manejador de 404 de Nest. Express atiende las rutas en el orden en que se registraron: si el 404 llega primero, se queda con `/mcp`.

En el log se ve el orden correcto:

```
[McpStrategy] MCP streamable-http transport mounted at /mcp (stateless)
[NestMicroservice] Nest microservice successfully started
...
[NestApplication] Nest application successfully started
```

Una consecuencia: como `/mcp` se monta directo en Express, no pasa por los guards, pipes ni interceptores de Nest. Para este video da igual, porque no hay login. En el módulo 7 del curso, cuando agregamos OAuth, la ruta se mueve a un controlador normal de Nest para que el guard la proteja.

### Qué significa «sin sesión»

En modo *stateless* el servidor no guarda nada entre pedidos: cada `POST /mcp` trae todo lo necesario y se responde solo. Es más simple de desplegar (no importa a qué instancia llegue cada pedido) y alcanza para tools que no necesitan avisarle nada al cliente por su cuenta. Un `GET /mcp` responde 405: en modo con sesión ese GET abre un canal para que el servidor envíe mensajes, y aquí no existe. Si abres `/mcp` en el navegador y ves 405, el servidor está bien.

### Para leer más
- [NestJS: aplicaciones híbridas](https://docs.nestjs.com/faq/hybrid-application)
- [@rekog/mcp-nest en GitHub](https://github.com/rekog-labs/MCP-Nest)
