import type { ModelMessage } from 'ai';
import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Conversacion } from './conversacion.entity';

@Entity('mensajes')
export class Mensaje {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Conversacion, (c) => c.mensajes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversacion_id' })
  conversacion: Conversacion;

  @Column({ type: 'varchar', length: 20 })
  rol: ModelMessage['role'];

  // El mensaje tal como lo entiende el AI SDK. jsonb guarda cualquier forma:
  // la base no lo valida, así que se trata como dato opaco.
  @Column('jsonb')
  contenido: Record<string, unknown>;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
