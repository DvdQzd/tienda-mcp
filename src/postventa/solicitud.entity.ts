import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type TipoSolicitud = 'cambio' | 'devolucion';
export type EstadoSolicitud = 'pendiente' | 'aprobada' | 'rechazada';

@Entity('solicitudes_postventa')
export class SolicitudPostventa {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'pedido_numero', type: 'text' })
  pedidoNumero: string;

  @Column({ type: 'text' })
  tipo: TipoSolicitud;

  @Column('text', { array: true })
  skus: string[];

  @Column('text')
  motivo: string;

  @Column({ type: 'boolean', default: false })
  falla: boolean;

  @Column({ type: 'text', default: 'pendiente' })
  estado: EstadoSolicitud;

  @Column({ type: 'text', nullable: true })
  nota: string | null;

  @CreateDateColumn({ name: 'creada_en', type: 'timestamptz' })
  creadaEn: Date;

  @Column({ name: 'resuelta_en', type: 'timestamptz', nullable: true })
  resueltaEn: Date | null;

  @Column({ name: 'resuelta_por', type: 'text', nullable: true })
  resueltaPor: string | null;
}
