import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { INSTRUCCIONES_CHAT, INSTRUCCIONES_EQUIPO } from '../asistente/instrucciones';
import { COLA_TAREAS } from '../colas/colas.module';
import { DocumentosHerramientas } from '../documentos/documentos.herramientas';
import { LlmService } from '../llm/llm.service';
import { contexto } from '../observabilidad/contexto';
import { ProductosHerramientas } from '../productos/productos.herramientas';
import type { DatosTarea, ResultadoTarea } from './tareas.service';

// Worker de tareas largas del asistente. concurrency: cuántas a la vez en este proceso;
// es la perilla para no pasarse de los límites de tu proveedor ni de tu presupuesto.
// maxStalledCount 0: si el proceso muere con una tarea a medias (un kill -9, una caída), BullMQ
// la marcaría "stalled" y la volvería a correr. Un agente no se repite: queda fallida.
// Un Ctrl+C o un deploy no la cortan: enableShutdownHooks() espera la tarea en curso (6.5).
@Processor(COLA_TAREAS, { concurrency: 2, maxStalledCount: 0 })
export class ProcesadorTareas extends WorkerHost {
  constructor(
    private readonly llm: LlmService,
    private readonly productos: ProductosHerramientas,
    private readonly documentos: DocumentosHerramientas,
  ) {
    super();
  }

  // El worker no nace de un request HTTP: el contexto lo armamos aquí, con el id del job,
  // para que las trazas de esta tarea se puedan buscar por "tarea:<id>".
  process(job: Job<DatosTarea, ResultadoTarea>): Promise<ResultadoTarea> {
    return contexto.ejecutar({ requestId: `tarea:${job.id}`, origen: 'tarea' }, () => this.procesar(job));
  }

  private async procesar(job: Job<DatosTarea, ResultadoTarea>): Promise<ResultadoTarea> {
    const { pregunta, equipo } = job.data;
    const { mensajesNuevos: _, ...resultado } = await this.llm.conversar({
      instrucciones: equipo ? INSTRUCCIONES_EQUIPO : INSTRUCCIONES_CHAT,
      pregunta,
      herramientas: {
        ...this.productos.paraAiSdk({ puedeEscribir: equipo }),
        ...this.documentos.paraAiSdk(),
      },
      maxPasos: 10, // más margen que el chat: aquí nadie está esperando la respuesta
      timeoutMs: 120_000,
      // Cada paso queda visible en GET /asistente/tareas/:id mientras la tarea corre.
      alTerminarPaso: (pasos) => job.updateProgress({ pasos }),
      // Nadie está mirando una tarea en segundo plano: no puede cambiar datos por su cuenta.
      // Con 'denied' la herramienta no se ejecuta y el modelo recibe el motivo para contarlo.
      aprobaciones: {
        ajustar_stock: {
          type: 'denied',
          reason:
            'Las tareas en segundo plano no ajustan stock. Indica el ajuste que propones ' +
            '(SKU, cantidad y motivo) para que alguien del equipo lo haga desde el chat.',
        },
      },
    });
    return resultado;
  }
}
