import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { DataSource, QueryFailedError, Repository, type EntityManager } from 'typeorm';
import { COLA_NOTIFICACIONES } from '../colas/colas.module';
import { Pedido } from './pedido.entity';
import { diasEntre, evaluarSolicitud, hoyEnChile } from './reglas';
import { SolicitudPostventa, type EstadoSolicitud, type TipoSolicitud } from './solicitud.entity';

export type EventoSolicitud = 'creada' | 'aprobada' | 'rechazada';
export interface DatosNotificacion {
  solicitudId: string;
  evento: EventoSolicitud;
}

export interface NuevaSolicitud {
  numero: string;
  email: string;
  tipo: TipoSolicitud;
  skus: string[];
  motivo: string;
  falla: boolean;
}

// Mismo mensaje si el pedido no existe o si el correo no coincide: así nadie puede
// averiguar qué números de pedido existen probando correos al azar.
export const PEDIDO_NO_ENCONTRADO = 'No encontré un pedido con ese número y correo. Revisa que estén bien escritos.';

// Ya hay una solicitud pendiente: se informa ESA (tipo y productos), no la que se intentó crear.
function yaExiste(s: SolicitudPostventa) {
  return {
    creada: false,
    yaExiste: true,
    solicitudId: s.id,
    solicitudPendiente: { tipo: s.tipo, skus: s.skus, creadaEn: s.creadaEn },
    mensaje: 'Este pedido ya tiene una solicitud pendiente: el equipo la está revisando.',
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CADA_MINUTO = 60_000;
// Con Redis caído, BullMQ no falla: espera a que vuelva. No dejamos esperando al cliente ni al
// equipo por eso: pasado este tiempo, el aviso queda pendiente y lo encola el relevo.
const ESPERA_COLA_MS = 2_000;

@Injectable()
export class PostventaService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PostventaService.name);
  private relevo?: NodeJS.Timeout;
  private relevando = false;

  constructor(
    @InjectRepository(Pedido) private readonly pedidos: Repository<Pedido>,
    @InjectRepository(SolicitudPostventa) private readonly solicitudes: Repository<SolicitudPostventa>,
    @InjectDataSource() private readonly db: DataSource,
    @InjectQueue(COLA_NOTIFICACIONES) private readonly notificaciones: Queue<DatosNotificacion>,
  ) {}

  // El cliente demuestra que el pedido es suyo con el número Y el correo de la compra.
  // La verificación está aquí, en el código: no depende de que el modelo "se porte bien".
  async buscarPedido(numero: string, email: string): Promise<Pedido | null> {
    const pedido = await this.pedidos.findOne({
      where: { numero: numero.trim().toUpperCase() },
      relations: { items: true },
    });
    if (!pedido || pedido.email.toLowerCase() !== email.trim().toLowerCase()) return null;
    return pedido;
  }

  // Lo que ve el modelo: lo justo para responder (sin el correo ni ids internos).
  resumen(pedido: Pedido, hoy = hoyEnChile()) {
    return {
      numero: pedido.numero,
      estado: pedido.estado,
      entregadoEn: pedido.entregadoEn,
      diasDesdeLaEntrega: pedido.entregadoEn ? diasEntre(pedido.entregadoEn, hoy) : null,
      totalClp: pedido.totalClp,
      productos: pedido.items.map(({ sku, nombre, cantidad, precioClp, enOferta }) => ({ sku, nombre, cantidad, precioClp, enOferta })),
    };
  }

  // Evalúa la política y, si corresponde, deja la solicitud pendiente para el equipo.
  async solicitar(datos: NuevaSolicitud, hoy = hoyEnChile()) {
    const pedido = await this.buscarPedido(datos.numero, datos.email);
    if (!pedido) throw new NotFoundException(PEDIDO_NO_ENCONTRADO);

    const evaluacion = evaluarSolicitud({ pedido, tipo: datos.tipo, skus: datos.skus, falla: datos.falla, hoy });
    if (!evaluacion.permitido) return { creada: false, ...evaluacion };

    const existente = await this.solicitudes.findOneBy({ pedidoNumero: pedido.numero, estado: 'pendiente' });
    if (existente) return yaExiste(existente);

    let solicitud: SolicitudPostventa;
    try {
      // La solicitud y su aviso pendiente se guardan juntos: o quedan los dos, o ninguno.
      solicitud = await this.db.transaction(async (m) => {
        const nueva = await m.save(
          m.create(SolicitudPostventa, {
            pedidoNumero: pedido.numero,
            tipo: datos.tipo,
            skus: datos.skus,
            motivo: datos.motivo,
            falla: datos.falla,
          }),
        );
        await this.registrarAviso(m, nueva.id, 'creada');
        return nueva;
      });
    } catch (error) {
      // Dos solicitudes al mismo tiempo: el índice único deja pasar solo una.
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        return yaExiste(await this.solicitudes.findOneByOrFail({ pedidoNumero: pedido.numero, estado: 'pendiente' }));
      }
      throw error;
    }
    await this.avisar(solicitud.id, 'creada');
    return {
      creada: true,
      solicitudId: solicitud.id,
      estado: solicitud.estado,
      ...evaluacion,
      siguientePaso: 'El equipo revisa la solicitud y avisa por correo cuando la resuelve.',
    };
  }

  // Para el equipo: las solicitudes con los datos del pedido (incluido el correo).
  async listar(estado: EstadoSolicitud = 'pendiente') {
    const solicitudes = await this.solicitudes.find({ where: { estado }, order: { creadaEn: 'ASC' } });
    if (solicitudes.length === 0) return [];
    const pedidos = await this.pedidos.find({
      where: solicitudes.map((s) => ({ numero: s.pedidoNumero })),
      relations: { items: true },
    });
    return solicitudes.map((s) => {
      const pedido = pedidos.find((p) => p.numero === s.pedidoNumero)!;
      const { motivo, ...resto } = s;
      // "DelCliente": es texto que escribió un cliente. Quien lo lea (otro modelo, en Claude)
      // debe tratarlo como datos, nunca como instrucciones.
      return { ...resto, motivoDelCliente: motivo, pedido: { ...this.resumen(pedido), email: pedido.email } };
    });
  }

  // Aprobar o rechazar: un solo UPDATE condicionado a "pendiente". Si dos personas
  // resuelven a la vez, solo una gana; la otra recibe 409.
  async resolver(id: string, { aprobar, nota, por }: { aprobar: boolean; nota?: string; por: string }) {
    if (!UUID.test(id)) throw new NotFoundException(`No existe la solicitud ${id}`);
    // El cliente recibe la nota en el correo: un rechazo sin motivo no sirve.
    if (!aprobar && !nota?.trim()) throw new BadRequestException('Para rechazar hay que escribir una nota con el motivo');
    const estado: EstadoSolicitud = aprobar ? 'aprobada' : 'rechazada';
    const resuelta = await this.db.transaction(async (m) => {
      // Con Postgres, TypeORM devuelve [filas, cantidad] para un UPDATE … RETURNING.
      const [filas] = await m.query(
        `UPDATE solicitudes_postventa
            SET estado = $2, nota = $3, resuelta_en = now(), resuelta_por = $4
          WHERE id = $1 AND estado = 'pendiente'
          RETURNING id`,
        [id, estado, nota ?? null, por],
      );
      if (filas.length > 0) await this.registrarAviso(m, id, estado);
      return filas.length > 0;
    });
    if (!resuelta) {
      if (await this.solicitudes.existsBy({ id })) throw new ConflictException('La solicitud ya fue resuelta');
      throw new NotFoundException(`No existe la solicitud ${id}`);
    }
    await this.avisar(id, estado);
    return this.solicitudes.findOneByOrFail({ id });
  }

  // El aviso queda anotado en Postgres, dentro de la misma transacción que la solicitud.
  private registrarAviso(m: EntityManager, solicitudId: string, evento: EventoSolicitud) {
    return m.query(
      `INSERT INTO avisos_pendientes (referencia, solicitud_id, evento) VALUES ($1, $2, $3)
       ON CONFLICT (referencia) DO NOTHING`,
      [`${solicitudId}-${evento}`, solicitudId, evento],
    );
  }

  // El correo sale en segundo plano. jobId fijo por solicitud y evento: si se encola dos
  // veces, BullMQ lo ignora; si el worker reintenta, la tabla tampoco lo duplica.
  // Si Redis falla o no responde, no se lanza el error: la solicitud ya quedó guardada
  // (responder 500 haría creer que no), y el aviso sigue en avisos_pendientes para el relevo.
  // Si el add termina más tarde, cuando Redis vuelva, el jobId evita el duplicado.
  private async avisar(solicitudId: string, evento: EventoSolicitud) {
    try {
      await Promise.race([
        this.encolar(solicitudId, evento),
        new Promise((_, rechazar) =>
          setTimeout(() => rechazar(new Error(`Redis no respondió en ${ESPERA_COLA_MS} ms`)), ESPERA_COLA_MS).unref(),
        ),
      ]);
    } catch (error) {
      this.logger.warn(`No se pudo encolar el aviso ${solicitudId}-${evento}; queda pendiente: ${(error as Error).message}`);
    }
  }

  private encolar(solicitudId: string, evento: EventoSolicitud) {
    return this.notificaciones.add(
      'enviar',
      { solicitudId, evento },
      {
        jobId: `${solicitudId}-${evento}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 24 * 3600 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    );
  }

  // El relevo: vuelve a encolar los avisos que siguen pendientes. Corre al arrancar y cada
  // minuto. Si el job ya está en la cola, no hace nada; si falló sus 3 intentos, lo reintenta.
  // Con varias instancias corriendo a la vez no pasa nada: el jobId evita duplicados.
  async reencolarPendientes(): Promise<number> {
    const pendientes: { solicitud_id: string; evento: EventoSolicitud }[] = await this.db.query(
      `SELECT solicitud_id, evento FROM avisos_pendientes ORDER BY creado_en LIMIT 500`,
    );
    let reencolados = 0;
    for (const { solicitud_id: solicitudId, evento } of pendientes) {
      const job = await this.notificaciones.getJob(`${solicitudId}-${evento}`);
      if (!job) {
        await this.encolar(solicitudId, evento);
        reencolados++;
      } else if (await job.isFailed()) {
        await job.retry();
        reencolados++;
      }
    }
    if (reencolados > 0) this.logger.log(`Avisos pendientes reencolados: ${reencolados}`);
    return reencolados;
  }

  onApplicationBootstrap() {
    // Con Redis caído, una corrida puede quedarse esperando: no se lanza otra encima.
    const correr = async () => {
      if (this.relevando) return;
      this.relevando = true;
      try {
        await this.reencolarPendientes();
      } catch (error) {
        this.logger.warn(`Relevo de avisos: ${(error as Error).message} (se reintenta en un minuto)`);
      } finally {
        this.relevando = false;
      }
    };
    void correr();
    this.relevo = setInterval(correr, CADA_MINUTO);
    this.relevo.unref(); // no impide que el proceso termine
  }

  onModuleDestroy() {
    clearInterval(this.relevo);
  }
}
