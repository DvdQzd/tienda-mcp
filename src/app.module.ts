import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { McpStrategy, StreamableHttpTransport } from '@rekog/mcp-nest';
import { AsistenteModule } from './asistente/asistente.module';
import { validarEnv } from './config/env';
import { LlmModule } from './llm/llm.module';
import { ProductosModule } from './productos/productos.module';

// Toda la configuración MCP vive en la estrategia.
export const mcp = new McpStrategy({
  name: 'tienda-mcp',
  version: '1.0.0',
  transports: [new StreamableHttpTransport()], // expone POST /mcp
});

@Module({
  imports: [
    // Lee .env, valida con Zod y deja ConfigService disponible en toda la app.
    ConfigModule.forRoot({ isGlobal: true, validate: validarEnv }),
    LlmModule,
    ProductosModule,
    AsistenteModule,
  ],
})
export class AppModule {}
