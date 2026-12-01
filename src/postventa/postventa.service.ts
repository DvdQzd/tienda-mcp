import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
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

@Injectable()
export class PostventaService {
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
      solicitud = await this.solicitudes.save(
        this.solicitudes.create({
          pedidoNumero: pedido.numero,
          tipo: datos.tipo,
          skus: datos.skus,
          motivo: datos.motivo,
          falla: datos.falla,
        }),
      );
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
    // Con Postgres, TypeORM devuelve [filas, cantidad] para un UPDATE … RETURNING.
    const [filas] = await this.db.query(
      `UPDATE solicitudes_postventa
          SET estado = $2, nota = $3, resuelta_en = now(), resuelta_por = $4
        WHERE id = $1 AND estado = 'pendiente'
        RETURNING id`,
      [id, estado, nota ?? null, por],
    );
    if (filas.length === 0) {
      if (await this.solicitudes.existsBy({ id })) throw new ConflictException('La solicitud ya fue resuelta');
      throw new NotFoundException(`No existe la solicitud ${id}`);
    }
    await this.avisar(id, estado);
    return this.solicitudes.findOneByOrFail({ id });
  }

  // El correo sale en segundo plano. jobId fijo por solicitud y evento: si se encola dos
  // veces, BullMQ lo ignora; si el worker reintenta, la tabla tampoco lo duplica.
  private avisar(solicitudId: string, evento: EventoSolicitud) {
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
}
