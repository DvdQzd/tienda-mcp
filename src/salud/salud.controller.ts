import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { COLA_TAREAS } from '../colas/colas.module';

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
      this.db.query('SELECT 1').then(() => 'ok', () => 'caído'),
      this.cola.getJobCounts('waiting').then(() => 'ok', () => 'caído'), // cualquier lectura a Redis sirve
    ]);
    const estado = { postgres, redis };
    if (postgres !== 'ok' || redis !== 'ok') throw new ServiceUnavailableException(estado);
    return { estado: 'ok', ...estado };
  }
}
