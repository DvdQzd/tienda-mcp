import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';

export interface Producto {
  sku: string;
  nombre: string;
  categoria: 'polera' | 'poleron';
  talla: 'S' | 'M' | 'L' | 'XL';
  color: string;
  precioClp: number;
  stock: number;
}

// En un proyecto real esto viene de tu base de datos (módulo 5).
// Para el demo usamos datos en memoria.
const PRODUCTOS_INICIALES: Producto[] = [
  { sku: 'POL-NEG-M', nombre: 'Polera básica', categoria: 'polera', talla: 'M', color: 'negro', precioClp: 12990, stock: 3 },
  { sku: 'POL-NEG-L', nombre: 'Polera básica', categoria: 'polera', talla: 'L', color: 'negro', precioClp: 12990, stock: 14 },
  { sku: 'POL-BLA-M', nombre: 'Polera básica', categoria: 'polera', talla: 'M', color: 'blanco', precioClp: 12990, stock: 0 },
  { sku: 'POL-BLA-S', nombre: 'Polera básica', categoria: 'polera', talla: 'S', color: 'blanco', precioClp: 12990, stock: 8 },
  { sku: 'PLN-GRI-L', nombre: 'Polerón canguro', categoria: 'poleron', talla: 'L', color: 'gris', precioClp: 29990, stock: 2 },
  { sku: 'PLN-GRI-XL', nombre: 'Polerón canguro', categoria: 'poleron', talla: 'XL', color: 'gris', precioClp: 29990, stock: 6 },
  { sku: 'PLN-AZU-M', nombre: 'Polerón canguro', categoria: 'poleron', talla: 'M', color: 'azul', precioClp: 29990, stock: 11 },
];

@Injectable()
export class ProductosService {
  private readonly logger = new Logger(ProductosService.name);
  // Copia por instancia: cada app (y cada test) parte con el mismo stock.
  private readonly productos: Producto[] = PRODUCTOS_INICIALES.map((p) => ({ ...p }));

  // Cada palabra del texto tiene que aparecer en algún campo ("polerón gris" → polerón Y gris).
  // Búsqueda simple y predecible: plurales a singular ("polerones grises" → poleron gris),
  // masculino o femenino ("negra" también busca "negro") y las tallas como palabra exacta.
  // Se compara palabra por palabra, no por pedazos: así "polera" no calza con "poleron".
  buscar(texto?: string): Producto[] {
    const palabras = normalizar(texto ?? '')
      .split(/\s+/)
      .filter((p) => p && p !== 'talla'); // "talla m": lo que importa es la "m"
    if (palabras.length === 0) return this.productos;
    return this.productos.filter((p) => {
      const campos = new Set(normalizar([p.sku, p.nombre, p.categoria, p.color].join(' ')).split(/\s+/));
      return palabras.every((palabra) =>
        TALLAS.has(palabra)
          ? p.talla.toLowerCase() === palabra
          : variantesDeBusqueda(palabra).some((v) => campos.has(v)),
      );
    });
  }

  porSku(sku: string): Producto {
    const producto = this.productos.find((p) => p.sku === sku.toUpperCase());
    if (!producto) throw new NotFoundException(`No existe el SKU ${sku}`);
    return producto;
  }

  stockBajo(umbral = 5): Producto[] {
    return this.productos.filter((p) => p.stock <= umbral).sort(
      (a, b) => a.stock - b.stock,
    );
  }

  ajustarStock(sku: string, cantidad: number, motivo: string): Producto {
    const producto = this.porSku(sku);
    const nuevoStock = producto.stock + cantidad;
    if (nuevoStock < 0) {
      throw new BadRequestException(
        `No se puede restar ${-cantidad}: ${producto.sku} tiene ${producto.stock} unidades`,
      );
    }
    producto.stock = nuevoStock;
    this.logger.log(`Stock ${producto.sku}: ${cantidad > 0 ? '+' : ''}${cantidad} (${motivo})`);
    return producto;
  }

  // Filtro exacto y determinista: lo que el modelo "entendió" se aplica aquí, con código.
  filtrar(filtros: FiltrosProducto): Producto[] {
    return this.productos.filter(
      (p) =>
        (!filtros.categoria || p.categoria === filtros.categoria) &&
        (!filtros.color || p.color === filtros.color) &&
        (!filtros.talla || p.talla === filtros.talla) &&
        (filtros.precioMaxClp === undefined || p.precioClp <= filtros.precioMaxClp) &&
        (!filtros.soloConStock || p.stock > 0),
    ).sort((a, b) => a.precioClp - b.precioClp);
  }

  // Los valores que existen en el catálogo. Se usan para armar el schema del modelo,
  // así no puede inventar un color que la tienda no vende.
  opciones() {
    const unicos = <K extends keyof Producto>(campo: K) =>
      [...new Set(this.productos.map((p) => p[campo]))] as Producto[K][];
    return {
      categorias: unicos('categoria'),
      colores: unicos('color'),
      tallas: unicos('talla'),
    };
  }
}

export interface FiltrosProducto {
  categoria?: Producto['categoria'];
  color?: string;
  talla?: Producto['talla'];
  precioMaxClp?: number;
  soloConStock?: boolean;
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
