import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

export type EstadoPedido = 'pagado' | 'despachado' | 'entregado';

@Entity('pedidos')
export class Pedido {
  @PrimaryColumn('text')
  numero: string;

  @Column('text')
  email: string;

  @Column({ type: 'text' })
  estado: EstadoPedido;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;

  // Columna date: TypeORM la devuelve como 'YYYY-MM-DD', sin horas ni zona horaria.
  @Column({ name: 'entregado_en', type: 'date', nullable: true })
  entregadoEn: string | null;

  @Column({ name: 'total_clp', type: 'integer' })
  totalClp: number;

  @OneToMany(() => ItemPedido, (item) => item.pedido, { cascade: ['insert'] })
  items: ItemPedido[];
}

@Entity('items_pedido')
export class ItemPedido {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Pedido, (p) => p.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'pedido_numero' })
  pedido: Pedido;

  @Column('text')
  sku: string;

  @Column('text')
  nombre: string;

  @Column('integer')
  cantidad: number;

  @Column({ name: 'precio_clp', type: 'integer' })
  precioClp: number;

  @Column({ name: 'en_oferta', type: 'boolean', default: false })
  enOferta: boolean;
}
