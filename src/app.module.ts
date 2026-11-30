import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { McpStrategy, StreamableHttpTransport } from '@rekog/mcp-nest';
import { AsistenteModule } from './asistente/asistente.module';
import { ColasModule } from './colas/colas.module';
import { CommonModule } from './common/common.module';
import { validarEnv } from './config/env';
import { DatabaseModule } from './database/database.module';
import { DocumentosModule } from './documentos/documentos.module';
import { LlmModule } from './llm/llm.module';
import { ProductosModule } from './productos/productos.module';
import { TareasModule } from './tareas/tareas.module';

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
    EventEmitterModule.forRoot(),
    DatabaseModule,
    ColasModule,
    CommonModule,
    LlmModule,
    ProductosModule,
    DocumentosModule,
    AsistenteModule,
    TareasModule,
  ],
})
export class AppModule {}
