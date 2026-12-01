import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversacionesModule } from '../conversaciones/conversaciones.module';
import { DocumentosModule } from '../documentos/documentos.module';
import { ItemPedido, Pedido } from './pedido.entity';
import { PedidosSeed } from './pedidos.seed';
import { PostventaChatService } from './postventa-chat.service';
import { PostventaController } from './postventa.controller';
import { PostventaHerramientas } from './postventa.herramientas';
import { PostventaMcp } from './postventa.mcp';
import { PostventaService } from './postventa.service';
import { ProcesadorNotificaciones } from './procesador-notificaciones';
import { SolicitudPostventa } from './solicitud.entity';

// Proyecto final: reutiliza conversaciones (memoria), documentos (RAG), LlmService (trazas,
// presupuesto), colas, MCP con roles y throttler. Lo nuevo es solo el dominio de postventa.
@Module({
  imports: [TypeOrmModule.forFeature([Pedido, ItemPedido, SolicitudPostventa]), ConversacionesModule, DocumentosModule],
  controllers: [PostventaController, PostventaMcp],
  providers: [PostventaService, PostventaHerramientas, PostventaChatService, PedidosSeed, ProcesadorNotificaciones],
  exports: [PostventaService, PostventaChatService, PedidosSeed],
})
export class PostventaModule {}
