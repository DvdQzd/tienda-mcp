import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Conversacion } from './conversacion.entity';
import { ConversacionesService } from './conversaciones.service';
import { Mensaje } from './mensaje.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Conversacion, Mensaje])],
  providers: [ConversacionesService],
  exports: [ConversacionesService],
})
export class ConversacionesModule {}
