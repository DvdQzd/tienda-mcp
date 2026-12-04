import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerModule } from '@nestjs/throttler';
import { AsistenteModule } from './asistente/asistente.module';
import { ColasModule } from './colas/colas.module';
import { CommonModule } from './common/common.module';
import { validarEnv, type Env } from './config/env';
import { DatabaseModule } from './database/database.module';
import { DocumentosModule } from './documentos/documentos.module';
import { LlmModule } from './llm/llm.module';
import { McpModule } from './mcp/mcp.module';
import { ObservabilidadModule } from './observabilidad/observabilidad.module';
import { PostventaModule } from './postventa/postventa.module';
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
    // Límite de requests por IP (módulo 8). Se aplica con @UseGuards(ThrottlerGuard) donde
    // cada request cuesta plata (el asistente). Guarda los contadores en memoria: con
    // varias instancias, cada una cuenta por separado (para eso existe un storage en Redis).
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [{ ttl: 60_000, limit: config.get('LIMITE_ASISTENTE_POR_MINUTO', { infer: true }) }],
        // Un solo contador por IP para todas las rutas con el guard (chat, stream, tareas,
        // postventa…). Sin esto, cada ruta tiene su propio límite y se suman.
        generateKey: (_contexto, ip) => `ia:${ip}`,
        // Por defecto el 429 dice "ThrottlerException: Too Many Requests" en inglés; el resto
        // de la API responde en español. La ventana es de 60 s (ttl de arriba).
        errorMessage: 'Demasiadas peticiones desde tu IP. Espera un minuto y vuelve a intentarlo.',
      }),
    }),
    DatabaseModule,
    ColasModule,
    CommonModule,
    ObservabilidadModule,
    LlmModule,
    ProductosModule,
    DocumentosModule,
    AsistenteModule,
    TareasModule,
    PostventaModule,
    SaludModule,
  ],
})
export class AppModule {}
