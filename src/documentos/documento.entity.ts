import { Column, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Fragmento } from './fragmento.entity';

// Un documento de la tienda (por ejemplo, la política de cambios).
@Entity('documentos')
export class Documento {
  @PrimaryGeneratedColumn()
  id: number;

  // Identificador estable: el nombre del archivo sin extensión.
  @Column({ length: 80, unique: true })
  slug: string;

  @Column({ length: 200 })
  titulo: string;

  // Con qué modelo de embeddings se indexó (módulo 5b).
  @Column({ name: 'embedding_modelo', type: 'varchar', length: 120, nullable: true })
  embeddingModelo: string | null;

  @UpdateDateColumn({ name: 'actualizado_en', type: 'timestamptz' })
  actualizadoEn: Date;

  @OneToMany(() => Fragmento, (f) => f.documento)
  fragmentos: Fragmento[];
}
