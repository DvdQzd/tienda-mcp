import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, MoreThan, QueryFailedError, Repository, type FindOptionsWhere } from 'typeorm';
import { Producto, type Categoria, type Talla } from './producto.entity';
import { EVENTO_TEXTO_CAMBIADO, textoParaEmbedding } from './productos-vectorizacion.service';

export type { Producto } from './producto.entity';

export type DatosProducto = Pick<
  Producto,
  'sku' | 'nombre' | 'descripcion' | 'categoria' | 'talla' | 'color' | 'precioClp' | 'stock'
>;
export type CambiosProducto = Partial<Omit<DatosProducto, 'sku' | 'stock'>>;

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

  constructor(
    @InjectRepository(Producto) private readonly repo: Repository<Producto>,
    private readonly eventos: EventEmitter2,
  ) {}

  // Un producto nuevo nace sin embedding: el evento dispara su vectorización.
  async crear(datos: DatosProducto): Promise<Producto> {
    const sku = datos.sku.toUpperCase();
    try {
      await this.repo.insert({ ...datos, sku });
    } catch (error) {
      // La llave primaria decide, también si llegan dos POST con el mismo SKU a la vez.
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException(`Ya existe el SKU ${sku}`);
      }
      throw error;
    }
    this.eventos.emit(EVENTO_TEXTO_CAMBIADO, { sku });
    return this.porSku(sku);
  }

  // Si cambia el texto que se vectoriza, el embedding viejo se borra en la MISMA
  // actualización (nunca queda un vector que describe otra cosa) y se pide uno nuevo.
  // Si solo cambia el precio, el embedding sigue sirviendo: no se paga de nuevo.
  async actualizar(sku: string, cambios: CambiosProducto): Promise<Producto> {
    const actual = await this.porSku(sku);
    if (Object.keys(cambios).length === 0) return actual; // nada que cambiar
    const nuevo = { ...actual, ...cambios };
    const cambioElTexto = textoParaEmbedding(actual) !== textoParaEmbedding(nuevo);

    await this.repo.update(actual.sku, {
      ...cambios,
      ...(cambioElTexto && { embedding: null, embeddingHash: null, embeddingModelo: null }),
    });
    if (cambioElTexto) this.eventos.emit(EVENTO_TEXTO_CAMBIADO, { sku: actual.sku });
    return this.porSku(actual.sku);
  }

  // Cada palabra del texto tiene que aparecer en algún campo ("polerón gris" → polerón Y gris).
  // Búsqueda simple y predecible: plurales a singular ("polerones grises" → poleron gris),
  // masculino o femenino ("negra" también busca "negro") y las tallas como palabra exacta.
  // Se compara palabra por palabra, no por pedazos: así "polera" no calza con "poleron".
  async buscar(texto?: string): Promise<Producto[]> {
    const palabras = normalizar(texto ?? '').split(/\s+/).filter(Boolean);
    const consulta = this.repo.createQueryBuilder('p').orderBy('p.sku');
    // Con un espacio a cada lado, ' polera ' solo calza con la palabra entera, no con ' poleron '.
    const campos = `unaccent(' ' || p.sku || ' ' || p.nombre || ' ' || p.categoria || ' ' || p.color || ' ')`;
    palabras.forEach((palabra, i) => {
      if (palabra === 'talla') return; // "talla m": lo que importa es la "m"
      if (TALLAS.has(palabra)) {
        consulta.andWhere(`p.talla = :t${i}`, { [`t${i}`]: palabra.toUpperCase() });
        return;
      }
      const variantes = variantesDeBusqueda(palabra);
      // unaccent quita las tildes en la base: "basica" encuentra "básica".
      consulta.andWhere(
        `(${variantes.map((_, j) => `${campos} ILIKE :p${i}_${j}`).join(' OR ')})`,
        Object.fromEntries(variantes.map((v, j) => [`p${i}_${j}`, `% ${escaparLike(v)} %`])),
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
  // Con referencia (el id de la llamada a la herramienta, o la clave que manda el cliente MCP),
  // el ajuste es idempotente: repetir la misma llamada no vuelve a sumar. Cada ajuste queda en ajustes_stock.
  async ajustarStock(sku: string, cantidad: number, motivo: string, referencia?: string): Promise<Producto> {
    return this.repo.manager.transaction(async (tx) => {
      const registrado = await tx.query(
        `INSERT INTO ajustes_stock (referencia, sku, cantidad, motivo) VALUES ($1, $2, $3, $4)
         ON CONFLICT (referencia) DO NOTHING RETURNING id`,
        [referencia ?? null, sku.toUpperCase(), cantidad, motivo],
      );
      if (registrado.length === 0) {
        // La misma referencia con otro SKU o cantidad no es un reintento: es una clave repetida.
        const [previo] = await tx.query(`SELECT sku, cantidad FROM ajustes_stock WHERE referencia = $1`, [referencia]);
        if (previo.sku !== sku.toUpperCase() || previo.cantidad !== cantidad) {
          throw new ConflictException(`La referencia ${referencia} ya se usó para otro ajuste (${previo.sku}, ${previo.cantidad})`);
        }
        this.logger.warn(`Ajuste ${referencia} ya aplicado: no se repite`);
        return this.porSku(sku);
      }
      return this.aplicarAjuste(tx.getRepository(Producto), sku, cantidad, motivo);
    });
  }

  private async aplicarAjuste(repo: Repository<Producto>, sku: string, cantidad: number, motivo: string) {
    const resultado = await repo
      .createQueryBuilder()
      .update(Producto)
      .set({ stock: () => 'stock + :cantidad' })
      .where('sku = :sku AND stock + :cantidad >= 0', { sku: sku.toUpperCase(), cantidad })
      // Columnas explícitas: con '*' viajaría también el embedding (768 números).
      .returning(['sku', 'nombre', 'descripcion', 'categoria', 'talla', 'color', 'precio_clp', 'stock'])
      .execute();

    if (!resultado.affected) {
      // El error deshace la transacción: el ajuste tampoco queda registrado.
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
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''); // quita tildes
}

const TALLAS = new Set(['s', 'm', 'l', 'xl']);

// La palabra tal cual, sin la "s" final y sin el "es" final: "poleras" → polera, "polerones" → poleron.
// Y la otra terminación: "negra" también busca "negro". Las variantes que no existen ("polerone",
// "polero") no molestan: se comparan contra palabras completas, así que no calzan con nada.
function variantesDeBusqueda(palabra: string): string[] {
  const variantes = new Set([palabra]);
  if (palabra.length > 3 && palabra.endsWith('s')) variantes.add(palabra.slice(0, -1));
  if (palabra.length > 4 && palabra.endsWith('es')) variantes.add(palabra.slice(0, -2));
  for (const v of [...variantes]) {
    if (v.length >= 4 && /[ao]$/.test(v)) variantes.add(v.slice(0, -1) + (v.endsWith('a') ? 'o' : 'a'));
  }
  return [...variantes];
}

// % y _ son comodines en LIKE: escritos por el usuario, se buscan literalmente.
function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}
