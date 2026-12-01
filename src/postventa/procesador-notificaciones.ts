import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Job } from 'bullmq';
import { DataSource } from 'typeorm';
import { COLA_NOTIFICACIONES } from '../colas/colas.module';
import type { DatosNotificacion, EventoSolicitud } from './postventa.service';

// Plantillas fijas: un aviso de estado no necesita un modelo de IA. Es más barato,
// más rápido y nunca dice algo que no debería.
const TIPO: Record<string, string> = { cambio: 'cambio', devolucion: 'devolución' };

const PLANTILLAS: Record<EventoSolicitud, (s: FilaSolicitud) => { asunto: string; cuerpo: string }> = {
  creada: (s) => ({
    asunto: `Recibimos tu solicitud de ${TIPO[s.tipo]} (pedido ${s.pedido_numero})`,
    cuerpo: `Hola: recibimos tu solicitud de ${TIPO[s.tipo]} para ${s.skus.join(', ')}. La revisamos y te avisamos por este medio.`,
  }),
  aprobada: (s) => ({
    asunto: `Aprobamos tu ${TIPO[s.tipo]} (pedido ${s.pedido_numero})`,
    cuerpo: `Hola: tu solicitud de ${TIPO[s.tipo]} fue aprobada.${s.nota ? ` ${s.nota}` : ''} Te enviaremos la etiqueta de despacho.`,
  }),
  rechazada: (s) => ({
    asunto: `Tu solicitud de ${TIPO[s.tipo]} (pedido ${s.pedido_numero})`,
    cuerpo: `Hola: no pudimos aprobar tu solicitud de ${TIPO[s.tipo]}.${s.nota ? ` Motivo: ${s.nota}` : ''} Si tienes dudas, responde este correo.`,
  }),
};

interface FilaSolicitud {
  tipo: string;
  pedido_numero: string;
  skus: string[];
  nota: string | null;
  email: string;
}

// "Envía" el correo dejándolo en la tabla notificaciones (una bandeja de salida).
// Con un proveedor de correo real no basta con cambiar el INSERT: hay que guardar si el envío
// salió (pendiente / enviada) o usar la llave de idempotencia del proveedor, para que un
// reintento no se salte el correo ni lo mande dos veces.
@Processor(COLA_NOTIFICACIONES, { concurrency: 4 })
export class ProcesadorNotificaciones extends WorkerHost {
  private readonly logger = new Logger(ProcesadorNotificaciones.name);

  constructor(@InjectDataSource() private readonly db: DataSource) {
    super();
  }

  async process(job: Job<DatosNotificacion>) {
    return this.enviar(job.data);
  }

  async enviar({ solicitudId, evento }: DatosNotificacion) {
    const [solicitud]: FilaSolicitud[] = await this.db.query(
      `SELECT s.tipo, s.pedido_numero, s.skus, s.nota, p.email
         FROM solicitudes_postventa s JOIN pedidos p ON p.numero = s.pedido_numero
        WHERE s.id = $1`,
      [solicitudId],
    );
    if (!solicitud) return { enviada: false }; // se borró (y su aviso pendiente, en cascada)
    const { asunto, cuerpo } = PLANTILLAS[evento](solicitud);
    const referencia = `${solicitudId}-${evento}`;
    // El correo queda en la bandeja y el aviso deja de estar pendiente en la misma transacción.
    // referencia única: si el job se reintenta después de insertar, no se duplica el correo.
    return this.db.transaction(async (m) => {
      const filas = await m.query(
        `INSERT INTO notificaciones (email, asunto, cuerpo, referencia) VALUES ($1, $2, $3, $4)
         ON CONFLICT (referencia) DO NOTHING RETURNING id`,
        [solicitud.email, asunto, cuerpo, referencia],
      );
      await m.query(`DELETE FROM avisos_pendientes WHERE referencia = $1`, [referencia]);
      return { enviada: filas.length > 0 };
    });
  }

  @OnWorkerEvent('failed')
  alFallar(job: Job<DatosNotificacion> | undefined, error: Error) {
    this.logger.warn(`Notificación ${job?.id} falló (intento ${job?.attemptsMade}): ${error.message}`);
  }
}
