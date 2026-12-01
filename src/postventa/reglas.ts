import type { Pedido } from './pedido.entity';
import type { TipoSolicitud } from './solicitud.entity';

// Las reglas de docs/politicas/cambios-y-devoluciones.md, escritas como código.
// El modelo EXPLICA la política (con buscar_politicas); el código DECIDE si corresponde.
// Así una respuesta convincente del modelo nunca aprueba una devolución fuera de plazo.
export const PLAZO_CAMBIO_DIAS = 30;
export const PLAZO_DEVOLUCION_DIAS = 10;

export interface Evaluacion {
  permitido: boolean;
  razon: string;
  condiciones: string[]; // lo que el cliente tiene que saber o cumplir
}

export interface DatosEvaluacion {
  pedido: Pick<Pedido, 'estado' | 'entregadoEn' | 'items'>;
  tipo: TipoSolicitud;
  skus: string[];
  falla: boolean;
  hoy: string; // 'YYYY-MM-DD'
}

export function evaluarSolicitud({ pedido, tipo, skus, falla, hoy }: DatosEvaluacion): Evaluacion {
  if (pedido.estado !== 'entregado' || !pedido.entregadoEn) {
    return {
      permitido: false,
      razon: `El pedido todavía no se entrega (estado: ${pedido.estado}). Los plazos se cuentan desde que lo recibes.`,
      condiciones: [],
    };
  }

  const items = pedido.items.filter((item) => skus.includes(item.sku));
  const faltantes = skus.filter((sku) => !pedido.items.some((item) => item.sku === sku));
  if (faltantes.length > 0 || items.length === 0) {
    return {
      permitido: false,
      razon: `Estos productos no están en el pedido: ${faltantes.join(', ') || '(ninguno indicado)'}.`,
      condiciones: [],
    };
  }

  const dias = diasEntre(pedido.entregadoEn, hoy);

  if (falla) {
    return {
      permitido: true,
      razon: 'Prenda con falla de fabricación: corresponde cambio o devolución, a elección del cliente.',
      condiciones: ['Enviar una foto de la falla y el número de pedido', 'La tienda paga los despachos'],
    };
  }

  if (tipo === 'cambio') {
    if (dias > PLAZO_CAMBIO_DIAS) {
      return {
        permitido: false,
        razon: `Pasaron ${dias} días desde la entrega y el plazo para cambios es de ${PLAZO_CAMBIO_DIAS} días corridos.`,
        condiciones: [],
      };
    }
    return {
      permitido: true,
      razon: `Dentro del plazo de cambio (${dias} de ${PLAZO_CAMBIO_DIAS} días).`,
      condiciones: ['Prenda sin uso, sin lavar y con etiqueta', 'Si es tu primer cambio, el despacho es gratis'],
    };
  }

  if (items.some((item) => item.enOferta)) {
    return {
      permitido: false,
      razon: 'Los productos comprados en oferta no tienen devolución de dinero (salvo falla). Sí se pueden cambiar por talla o color.',
      condiciones: [],
    };
  }
  if (dias > PLAZO_DEVOLUCION_DIAS) {
    return {
      permitido: false,
      razon: `Pasaron ${dias} días desde la entrega y el plazo para devoluciones es de ${PLAZO_DEVOLUCION_DIAS} días corridos.`,
      condiciones: dias <= PLAZO_CAMBIO_DIAS ? ['Todavía se puede pedir un cambio de talla o color'] : [],
    };
  }
  return {
    permitido: true,
    razon: `Dentro del plazo de devolución (${dias} de ${PLAZO_DEVOLUCION_DIAS} días).`,
    condiciones: [
      'Prenda sin uso y con etiqueta',
      'El despacho de vuelta lo paga el cliente',
      'El dinero vuelve al mismo medio de pago en hasta 10 días hábiles desde que la prenda llega a bodega',
    ],
  };
}

// Días corridos entre dos fechas 'YYYY-MM-DD' (sin horas: no hay problemas de zona horaria).
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

// "Hoy" en Chile, no en la zona del servidor (que en la nube suele ser UTC).
export function hoyEnChile(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(ahora);
}

export function haceDias(dias: number, hoy = hoyEnChile()): string {
  return new Date(Date.parse(`${hoy}T00:00:00Z`) - dias * 86_400_000).toISOString().slice(0, 10);
}
