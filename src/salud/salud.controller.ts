import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { COLA_TAREAS } from '../colas/colas.module';

// Con Redis caído, BullMQ reintenta para siempre: sin un tope, /salud no respondería nunca.
function conTimeout(consulta: Promise<unknown>, ms = 3000): Promise<'ok' | 'caído'> {
  return Promise.race([
    consulta.then(() => 'ok' as const, () => 'caído' as const),
    new Promise<'caído'>((resolve) => setTimeout(() => resolve('caído'), ms).unref()),
  ]);
}

// Para la plataforma de deploy: si responde 503, no se le manda tráfico a esta instancia.
@Controller('salud')
export class SaludController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectQueue(COLA_TAREAS) private readonly cola: Queue,
  ) {}

  @Get()
  async revisar() {
    const [postgres, redis] = await Promise.all([
      conTimeout(this.db.query('SELECT 1')),
      conTimeout(this.cola.getJobCounts('waiting')), // cualquier lectura a Redis sirve
    ]);
    const estado = { postgres, redis };
    if (postgres !== 'ok' || redis !== 'ok') throw new ServiceUnavailableException(estado);
    return { estado: 'ok', ...estado };
  }
}
