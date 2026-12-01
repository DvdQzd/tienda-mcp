import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AsistenteModule } from './asistente/asistente.module';
import { ColasModule } from './colas/colas.module';
import { CommonModule } from './common/common.module';
import { validarEnv } from './config/env';
import { DatabaseModule } from './database/database.module';
import { DocumentosModule } from './documentos/documentos.module';
import { LlmModule } from './llm/llm.module';
import { McpModule } from './mcp/mcp.module';
import { ProductosModule } from './productos/productos.module';
import { SaludModule } from './salud/salud.module';
import { TareasModule } from './tareas/tareas.module';

@Module({
  imports: [
    // Lee .env, valida con Zod y deja ConfigService disponible en toda la app.
    ConfigModule.forRoot({ isGlobal: true, validate: validarEnv }),
    // MCP y OAuth. Carga el .env por su cuenta (ver mcp.module.ts): ConfigModule lo carga de forma asíncrona.
    McpModule.registrar(),
    EventEmitterModule.forRoot(),
    DatabaseModule,
    ColasModule,
    CommonModule,
    LlmModule,
    ProductosModule,
    DocumentosModule,
    AsistenteModule,
    TareasModule,
    SaludModule,
  ],
})
export class AppModule {}
