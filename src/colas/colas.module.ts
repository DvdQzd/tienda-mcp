import { BullModule } from '@nestjs/bullmq';
import { Global, Module, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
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

const ESPERA_REDIS_MS = 2_000;
const REDIS_NO_RESPONDE = 'Las colas no están disponibles: Redis no responde. Intenta en unos segundos.';

// Usa la cola (encolar, leer un job) sin dejar el request colgado si Redis no está.
// La conexión es una sola: cada worker hereda la de su cola y necesita maxRetriesPerRequest: null.
// Con eso, si Redis está caído, cola.add() espera a que vuelva. Aquí, 2 s como máximo y luego 503.
export async function usarCola<T>(cola: Queue, accion: () => Promise<T>): Promise<T> {
  let plazo: NodeJS.Timeout | undefined;
  const tiempoAgotado = new Promise<never>((_, rechazar) => {
    plazo = setTimeout(() => rechazar(new ServiceUnavailableException(REDIS_NO_RESPONDE)), ESPERA_REDIS_MS);
  });
  try {
    // Si Redis no conectó desde el arranque, la acción ni se intenta.
    await Promise.race([cola.waitUntilReady(), tiempoAgotado]);
    // Si se cayó después, el comando queda esperando en ioredis y puede completarse cuando vuelva.
    return await Promise.race([accion(), tiempoAgotado]);
  } finally {
    clearTimeout(plazo);
  }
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
