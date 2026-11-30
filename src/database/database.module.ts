import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from '../config/env';
import { opcionesBaseDeDatos } from './opciones';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        opcionesBaseDeDatos(config.get('DATABASE_URL', { infer: true })),
    }),
  ],
})
export class DatabaseModule {}
