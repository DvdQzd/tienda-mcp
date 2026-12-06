import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import { COLA_TAREAS, usarCola } from '../colas/colas.module';
import type { PasoHerramienta, RespuestaConHerramientas } from '../llm/llm.service';

export interface DatosTarea {
  pregunta: string;
  equipo: boolean; // el permiso se decide al encolar, en la API, no en el worker
}
export type ResultadoTarea = Omit<RespuestaConHerramientas, 'mensajesNuevos'>;

@Injectable()
export class TareasService {
  constructor(@InjectQueue(COLA_TAREAS) private readonly cola: Queue<DatosTarea, ResultadoTarea>) {}

  async crear(datos: DatosTarea): Promise<string> {
    // Con Redis caído, 503 en vez de un request colgado.
    const job = await usarCola(this.cola, () =>
      this.cola.add('conversar', datos, {
        // Id aleatorio: con ids correlativos (1, 2, 3…) cualquiera podría leer las tareas de otros.
        jobId: randomUUID(),
        // Sin reintentos automáticos: un agente que ya ajustó stock y falla al final
        // lo volvería a ajustar. Los reintentos seguros ocurren dentro, en cada llamada al modelo.
        attempts: 1,
        removeOnComplete: { age: 24 * 3600 }, // el resultado se puede consultar por un día
        removeOnFail: { age: 24 * 3600 },
      }),
    );
    return job.id!;
  }

  async estado(id: string) {
    // Primero el estado y después el job: el estado solo avanza, así que el job leído
    // después ya trae el resultado (o el error) que corresponde a ese estado.
    const estado = await usarCola(this.cola, () => this.cola.getJobState(id)); // waiting | active | completed | failed | unknown
    const job = estado === 'unknown' ? undefined : await usarCola(this.cola, () => this.cola.getJob(id));
    if (!job) throw new NotFoundException(`No existe la tarea ${id} (o ya expiró)`);
    const progreso = (job.progress as { pasos?: PasoHerramienta[] } | number) || {};
    return {
      id,
      estado,
      pasos: typeof progreso === 'object' ? (progreso.pasos ?? []) : [],
      resultado: estado === 'completed' ? job.returnvalue : undefined,
      error: estado === 'failed' ? job.failedReason : undefined,
    };
  }
}
