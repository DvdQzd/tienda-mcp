import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';

export const COLA_VECTORIZACION = 'vectorizacion';
export const COLA_TAREAS = 'tareas-agente';
export const COLA_NOTIFICACIONES = 'notificaciones'; // módulo 9

// Opciones de conexión a partir de REDIS_URL (redis://usuario:clave@host:puerto/db).
export function conexionRedis(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    // URL deja usuario y clave codificados (p%40ss); Redis espera el texto real (p@ss).
    username: decodeURIComponent(u.username) || undefined,
    password: decodeURIComponent(u.password) || undefined,
    db: Number(u.pathname.slice(1) || 0),
    maxRetriesPerRequest: null, // BullMQ lo exige para los workers
    tls: u.protocol === 'rediss:' ? {} : undefined, // rediss:// = Redis administrado con TLS
  };
}

@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        connection: conexionRedis(config.get('REDIS_URL', { infer: true })),
      }),
    }),
    BullModule.registerQueue({ name: COLA_VECTORIZACION }, { name: COLA_TAREAS }, { name: COLA_NOTIFICACIONES }),
  ],
  exports: [BullModule],
})
export class ColasModule {}
