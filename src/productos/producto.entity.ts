import { Column, Entity, PrimaryColumn } from 'typeorm';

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
}
