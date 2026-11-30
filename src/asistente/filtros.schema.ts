import { z } from 'zod';
import type { ProductosService } from '../productos/productos.service';

// El schema se arma con los valores reales del catálogo.
// Cada .describe() es una instrucción para el modelo: escríbelas pensando en él.
export function crearSchemaFiltros(opciones: Awaited<ReturnType<ProductosService['opciones']>>) {
  return z.object({
    categoria: z
      .enum(aTupla(opciones.categorias))
      .optional()
      .describe('Tipo de prenda. "polerón", "buzo", "hoodie" o "sudadera" son poleron.'),
    color: z
      .enum(aTupla(opciones.colores))
      .optional()
      .describe('Color pedido, solo si coincide con uno de la lista. "plomo" es gris.'),
    talla: z.enum(aTupla(opciones.tallas)).optional().describe('Talla pedida'),
    precioMaxClp: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Precio máximo en pesos chilenos. "35 lucas" o "35 mil" = 35000.'),
    soloConStock: z
      .boolean()
      .default(true)
      .describe('false solo si la persona pide ver también lo agotado'),
  });
}

export type FiltrosBusqueda = z.infer<ReturnType<typeof crearSchemaFiltros>>;

function aTupla<T extends string>(valores: T[]): [T, ...T[]] {
  if (valores.length === 0) throw new Error('El catálogo no tiene valores para el enum');
  return valores as [T, ...T[]];
}
