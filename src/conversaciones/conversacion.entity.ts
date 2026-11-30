import { CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Mensaje } from './mensaje.entity';

@Entity('conversaciones')
export class Conversacion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn({ name: 'creada_en', type: 'timestamptz' })
  creadaEn: Date;

  @OneToMany(() => Mensaje, (m) => m.conversacion)
  mensajes: Mensaje[];
}
