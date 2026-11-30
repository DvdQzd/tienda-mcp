import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Documento } from './documento.entity';

// Dimensión de los embeddings. Cambiarla exige una migración y re-vectorizar todo.
export const DIMENSION_EMBEDDINGS = 768;

// Un pedazo de un documento, con su embedding. Es lo que se busca por similitud.
@Entity('fragmentos')
export class Fragmento {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Documento, (d) => d.fragmentos, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'documento_id' })
  documento: Documento;

  @Column('int')
  orden: number;

  @Column('text')
  texto: string;

  @Column('vector', { length: DIMENSION_EMBEDDINGS, select: false })
  embedding: number[];
}
