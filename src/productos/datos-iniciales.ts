import type { Producto } from './producto.entity';

type Fila = Omit<Producto, 'embedding' | 'embeddingHash' | 'embeddingModelo'>;

// Los 7 productos del inicio del curso (los tests de los módulos anteriores los usan).
const BASICOS: Fila[] = [
  { sku: 'POL-NEG-M', nombre: 'Polera básica', descripcion: 'Polera de algodón peinado, corte recto. Va con todo: el básico del clóset.', categoria: 'polera', talla: 'M', color: 'negro', precioClp: 12990, stock: 3 },
  { sku: 'POL-NEG-L', nombre: 'Polera básica', descripcion: 'Polera de algodón peinado, corte recto. Va con todo: el básico del clóset.', categoria: 'polera', talla: 'L', color: 'negro', precioClp: 12990, stock: 14 },
  { sku: 'POL-BLA-M', nombre: 'Polera básica', descripcion: 'Polera de algodón peinado, corte recto. Fresca para el verano.', categoria: 'polera', talla: 'M', color: 'blanco', precioClp: 12990, stock: 0 },
  { sku: 'POL-BLA-S', nombre: 'Polera básica', descripcion: 'Polera de algodón peinado, corte recto. Fresca para el verano.', categoria: 'polera', talla: 'S', color: 'blanco', precioClp: 12990, stock: 8 },
  { sku: 'PLN-GRI-L', nombre: 'Polerón canguro', descripcion: 'Polerón con capucha y bolsillo canguro, interior afelpado. Abriga harto en invierno.', categoria: 'poleron', talla: 'L', color: 'gris', precioClp: 29990, stock: 2 },
  { sku: 'PLN-GRI-XL', nombre: 'Polerón canguro', descripcion: 'Polerón con capucha y bolsillo canguro, interior afelpado. Abriga harto en invierno.', categoria: 'poleron', talla: 'XL', color: 'gris', precioClp: 29990, stock: 6 },
  { sku: 'PLN-AZU-M', nombre: 'Polerón canguro', descripcion: 'Polerón con capucha y bolsillo canguro, interior afelpado. Abriga harto en invierno.', categoria: 'poleron', talla: 'M', color: 'azul', precioClp: 29990, stock: 11 },
];

// Catálogo ampliado (módulo 5b): líneas con descripciones distintas, para que la
// búsqueda por significado tenga algo que encontrar. Cada línea × colores × tallas.
interface Linea {
  codigo: string;
  nombre: string;
  categoria: Producto['categoria'];
  descripcion: string;
  precioClp: number;
  colores: [codigo: string, color: string][];
  tallas: Producto['talla'][];
}

const LINEAS: Linea[] = [
  {
    codigo: 'TER', nombre: 'Polera térmica manga larga', categoria: 'polera', precioClp: 19990,
    descripcion: 'Primera capa térmica de manga larga que guarda el calor del cuerpo. Ideal para el frío, el invierno, la nieve o un trekking en la montaña.',
    colores: [['NEG', 'negro'], ['GRI', 'gris']], tallas: ['S', 'M', 'L'],
  },
  {
    codigo: 'LIN', nombre: 'Polera de lino', categoria: 'polera', precioClp: 24990,
    descripcion: 'Polera liviana de lino, fresca y transpirable para el calor del verano, la playa o vacaciones al norte.',
    colores: [['BEI', 'beige'], ['BLA', 'blanco']], tallas: ['M', 'L', 'XL'],
  },
  {
    codigo: 'DRY', nombre: 'Polera deportiva dry-fit', categoria: 'polera', precioClp: 17990,
    descripcion: 'Polera deportiva de tela técnica que seca rápido y no guarda olor. Para correr, ir al gimnasio o andar en bicicleta.',
    colores: [['AZU', 'azul'], ['VER', 'verde']], tallas: ['S', 'M', 'L', 'XL'],
  },
  {
    codigo: 'AND', nombre: 'Polera estampada Cordillera', categoria: 'polera', precioClp: 15990,
    descripcion: 'Polera de algodón con estampado de la cordillera de los Andes al atardecer. Buen regalo para alguien que ama la montaña.',
    colores: [['BLA', 'blanco'], ['NEG', 'negro']], tallas: ['S', 'M', 'L'],
  },
  {
    codigo: 'ORG', nombre: 'Polera de algodón orgánico', categoria: 'polera', precioClp: 16990,
    descripcion: 'Polera de cuello redondo hecha con algodón orgánico certificado, teñida sin químicos agresivos. Para quien busca ropa sustentable.',
    colores: [['VER', 'verde'], ['BEI', 'beige']], tallas: ['S', 'M', 'L', 'XL'],
  },
  {
    codigo: 'POL', nombre: 'Polerón polar', categoria: 'poleron', precioClp: 27990,
    descripcion: 'Polerón de polar sin capucha, abriga sin abultar. Cómodo para la oficina, para viajar o para usar debajo de una parka.',
    colores: [['AZU', 'azul'], ['BUR', 'burdeo']], tallas: ['M', 'L', 'XL'],
  },
  {
    codigo: 'OVR', nombre: 'Polerón oversize', categoria: 'poleron', precioClp: 32990,
    descripcion: 'Polerón de corte holgado y hombro caído, estilo urbano. Tela gruesa de algodón con capucha amplia.',
    colores: [['NEG', 'negro'], ['BEI', 'beige']], tallas: ['S', 'M', 'L'],
  },
  {
    codigo: 'ZIP', nombre: 'Polerón con cierre', categoria: 'poleron', precioClp: 31990,
    descripcion: 'Polerón con cierre completo y capucha, fácil de poner y sacar. Práctico para salir a pasear al perro o para entrenar.',
    colores: [['GRI', 'gris'], ['NEG', 'negro']], tallas: ['M', 'L', 'XL'],
  },
];

// Stock determinista (sin Math.random): el catálogo es el mismo en cada máquina y en cada test.
const AMPLIADO: Fila[] = LINEAS.flatMap((linea, i) =>
  linea.colores.flatMap(([codigoColor, color], j) =>
    linea.tallas.map((talla, k) => ({
      sku: `${linea.codigo}-${codigoColor}-${talla}`,
      nombre: linea.nombre,
      descripcion: linea.descripcion,
      categoria: linea.categoria,
      talla,
      color,
      precioClp: linea.precioClp,
      stock: (i * 7 + j * 5 + k * 3) % 13,
    })),
  ),
);

export const PRODUCTOS_INICIALES: Fila[] = [...BASICOS, ...AMPLIADO];
