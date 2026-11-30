import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { COLA_VECTORIZACION } from '../colas/colas.module';
import { ProductosVectorizacion } from './productos-vectorizacion.service';

// Worker de la cola de vectorización. Si process() lanza un error, BullMQ reintenta
// según attempts/backoff del job.
@Processor(COLA_VECTORIZACION, { concurrency: 4 })
export class ProcesadorVectorizacion extends WorkerHost {
  private readonly logger = new Logger(ProcesadorVectorizacion.name);

  constructor(private readonly vectorizacion: ProductosVectorizacion) {
    super();
  }

  async process(job: Job<{ sku: string }>) {
    await this.vectorizacion.sincronizar(job.data.sku);
  }

  @OnWorkerEvent('failed')
  alFallar(job: Job<{ sku: string }> | undefined, error: Error) {
    const intento = `${job?.attemptsMade ?? '?'}/${job?.opts.attempts ?? '?'}`;
    this.logger.warn(`Vectorizar ${job?.data.sku} falló (intento ${intento}): ${error.message}`);
  }
}
