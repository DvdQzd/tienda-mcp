import { Column, Entity, PrimaryColumn } from 'typeorm';
import { DIMENSION_EMBEDDINGS } from '../documentos/fragmento.entity';

export type Categoria = 'polera' | 'poleron';
export type Talla = 'S' | 'M' | 'L' | 'XL';

@Entity('productos')
export class Producto {
  @PrimaryColumn({ length: 32 })
  sku: string;

  @Column({ length: 120 })
  nombre: string;

  // Texto libre: lo que en el módulo 5b se vectoriza.
  @Column('text', { default: '' })
  descripcion: string;

  @Column({ type: 'varchar', length: 20 })
  categoria: Categoria;

  @Column({ type: 'varchar', length: 4 })
  talla: Talla;

  @Column({ length: 20 })
  color: string;

  @Column('int', { name: 'precio_clp' })
  precioClp: number;

  @Column('int')
  stock: number;

  // Columnas de vectorización (módulo 5b). select: false: no viajan en cada consulta.
  @Column('vector', { length: DIMENSION_EMBEDDINGS, nullable: true, select: false })
  embedding?: number[] | null;

  @Column({ name: 'embedding_hash', type: 'varchar', length: 64, nullable: true, select: false })
  embeddingHash?: string | null;

  @Column({ name: 'embedding_modelo', type: 'varchar', length: 120, nullable: true, select: false })
  embeddingModelo?: string | null;
}
