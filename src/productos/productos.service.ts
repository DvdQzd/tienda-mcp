import { Injectable, NotFoundException } from '@nestjs/common';

export interface Producto {
  sku: string;
  nombre: string;
  categoria: 'polera' | 'poleron';
  talla: 'S' | 'M' | 'L' | 'XL';
  color: string;
  precioClp: number;
  stock: number;
}

// En un proyecto real esto viene de tu base de datos.
// Para el demo usamos datos en memoria.
const PRODUCTOS: Producto[] = [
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
  // Cada palabra del texto tiene que aparecer en algún campo ("polerón gris" → polerón Y gris).
  buscar(texto?: string): Producto[] {
    const palabras = normalizar(texto ?? '').split(/\s+/).filter(Boolean);
    if (palabras.length === 0) return PRODUCTOS;
    return PRODUCTOS.filter((p) => {
      const campos = normalizar(
        [p.sku, p.nombre, p.categoria, p.color, `talla ${p.talla}`].join(' '),
      );
      return palabras.every((palabra) => campos.includes(palabra));
    });
  }

  porSku(sku: string): Producto {
    const producto = PRODUCTOS.find((p) => p.sku === sku.toUpperCase());
    if (!producto) throw new NotFoundException(`No existe el SKU ${sku}`);
    return producto;
  }

  stockBajo(umbral = 5): Producto[] {
    return PRODUCTOS.filter((p) => p.stock <= umbral).sort(
      (a, b) => a.stock - b.stock,
    );
  }
}

// Minúsculas y sin tildes, para que "poleron" encuentre "Polerón".
function normalizar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}
