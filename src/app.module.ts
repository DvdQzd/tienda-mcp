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
