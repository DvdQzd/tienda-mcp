import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, MoreThan, Repository, type FindOptionsWhere } from 'typeorm';
import { Producto, type Categoria, type Talla } from './producto.entity';

export type { Producto } from './producto.entity';

export interface FiltrosProducto {
  categoria?: Categoria;
  color?: string;
  talla?: Talla;
  precioMaxClp?: number;
  soloConStock?: boolean;
}

@Injectable()
export class ProductosService {
  private readonly logger = new Logger(ProductosService.name);

  constructor(@InjectRepository(Producto) private readonly repo: Repository<Producto>) {}

  // Cada palabra del texto tiene que aparecer en algún campo ("polerón gris" → polerón Y gris).
  async buscar(texto?: string): Promise<Producto[]> {
    const palabras = normalizar(texto ?? '').split(/\s+/).filter(Boolean);
    const consulta = this.repo.createQueryBuilder('p').orderBy('p.sku');
    palabras.forEach((palabra, i) => {
      // unaccent quita las tildes en la base: "basica" encuentra "básica".
      consulta.andWhere(
        `unaccent(p.sku || ' ' || p.nombre || ' ' || p.categoria || ' ' || p.color || ' talla ' || p.talla) ILIKE :p${i}`,
        { [`p${i}`]: `%${palabra}%` },
      );
    });
    return consulta.getMany();
  }

  async porSku(sku: string): Promise<Producto> {
    const producto = await this.repo.findOneBy({ sku: sku.toUpperCase() });
    if (!producto) throw new NotFoundException(`No existe el SKU ${sku}`);
    return producto;
  }

  stockBajo(umbral = 5): Promise<Producto[]> {
    return this.repo.find({ where: { stock: LessThanOrEqual(umbral) }, order: { stock: 'ASC' } });
  }

  // Un solo UPDATE atómico: si dos personas ajustan a la vez, ninguna pisa a la otra,
  // y la condición impide dejar el stock negativo (la tabla además tiene un CHECK).
  async ajustarStock(sku: string, cantidad: number, motivo: string): Promise<Producto> {
    const resultado = await this.repo
      .createQueryBuilder()
      .update(Producto)
      .set({ stock: () => 'stock + :cantidad' })
      .where('sku = :sku AND stock + :cantidad >= 0', { sku: sku.toUpperCase(), cantidad })
      .returning('*')
      .execute();

    if (!resultado.affected) {
      const producto = await this.porSku(sku); // 404 si no existe
      throw new BadRequestException(
        `No se puede restar ${-cantidad}: ${producto.sku} tiene ${producto.stock} unidades`,
      );
    }
    const actualizado = this.repo.create(
      (resultado.raw as Record<string, unknown>[]).map(desdeFila)[0],
    );
    this.logger.log(`Stock ${actualizado.sku}: ${cantidad > 0 ? '+' : ''}${cantidad} (${motivo})`);
    return actualizado;
  }

  // Filtro exacto y determinista: lo que el modelo "entendió" se aplica aquí, con código.
  filtrar(filtros: FiltrosProducto): Promise<Producto[]> {
    const where: FindOptionsWhere<Producto> = {};
    if (filtros.categoria) where.categoria = filtros.categoria;
    if (filtros.color) where.color = filtros.color;
    if (filtros.talla) where.talla = filtros.talla;
    if (filtros.precioMaxClp !== undefined) where.precioClp = LessThanOrEqual(filtros.precioMaxClp);
    if (filtros.soloConStock) where.stock = MoreThan(0);
    return this.repo.find({ where, order: { precioClp: 'ASC', sku: 'ASC' } });
  }

  // Los valores que existen en el catálogo. Se usan para armar el schema del modelo,
  // así no puede inventar un color que la tienda no vende.
  async opciones() {
    const unicos = async <K extends 'categoria' | 'color' | 'talla'>(campo: K) =>
      (
        await this.repo
          .createQueryBuilder('p')
          .select(`DISTINCT p.${campo}`, 'valor')
          .orderBy('valor')
          .getRawMany<{ valor: Producto[K] }>()
      ).map((f) => f.valor);
    return {
      categorias: await unicos('categoria'),
      colores: await unicos('color'),
      tallas: await unicos('talla'),
    };
  }
}

// RETURNING devuelve nombres de columna (precio_clp), no de propiedad.
function desdeFila(fila: Record<string, unknown>): Partial<Producto> {
  const { precio_clp, ...resto } = fila;
  return { ...resto, precioClp: precio_clp as number } as Partial<Producto>;
}

// Minúsculas y sin tildes, para que "poleron" encuentre "Polerón".
function normalizar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
