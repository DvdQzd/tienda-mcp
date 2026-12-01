import type { FiltrosBusqueda } from '../asistente/filtros.schema';
import type { RespuestaConHerramientas } from '../llm/llm.service';
import type { CasoAgente, CasoFiltros, CasoPoliticas } from './casos';

// Cada revisión es una comprobación con nombre: si un caso falla, se sabe exactamente por qué.
export interface Revision {
  nombre: string;
  ok: boolean;
  detalle?: string;
}

const CAMPOS_FILTROS = ['categoria', 'color', 'talla', 'precioMaxClp'] as const;

export function normalizar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

export function revisarPoliticas(caso: CasoPoliticas, slugs: string[]): Revision[] {
  const k = caso.k ?? 3;
  const posicion = slugs.slice(0, k).indexOf(caso.esperado);
  return [
    {
      nombre: `documento en el top ${k}`,
      ok: posicion !== -1,
      detalle: posicion === -1 ? `llegó: ${slugs.slice(0, k).join(', ') || '(nada)'}` : `posición ${posicion + 1}`,
    },
  ];
}

export function revisarFiltros(caso: CasoFiltros, filtros: FiltrosBusqueda | null): Revision[] {
  if (!filtros) return [{ nombre: 'formato válido', ok: false, detalle: 'el modelo no devolvió filtros válidos' }];
  return CAMPOS_FILTROS.map((campo) => {
    const esperado = caso.esperado[campo];
    const obtenido = filtros[campo];
    return {
      // Un campo que el cliente no dijo debe quedar vacío: inventar filtros esconde productos.
      nombre: esperado === undefined ? `${campo} vacío` : `${campo} = ${esperado}`,
      ok: obtenido === esperado,
      detalle: obtenido === esperado ? undefined : `obtuvo ${obtenido ?? '(vacío)'}`,
    };
  });
}

export function revisarAgente(caso: CasoAgente, respuesta: RespuestaConHerramientas): Revision[] {
  const usadas = respuesta.pasos.map((p) => p.herramienta);
  // Lo que el modelo pidió, aunque no se haya ejecutado (por ejemplo, esperando aprobación).
  const intentadas = [...usadas, ...respuesta.pendientes.map((p) => p.herramienta)];
  const texto = normalizar(respuesta.texto);
  const revisiones: Revision[] = [
    { nombre: 'terminó', ok: respuesta.estado === 'completa', detalle: respuesta.estado },
  ];

  for (const esperada of caso.herramientas ?? []) {
    const opciones = esperada.split('|');
    revisiones.push({
      nombre: `usa ${esperada}`,
      ok: opciones.some((h) => usadas.includes(h)),
      detalle: `usó: ${usadas.join(', ') || '(ninguna)'}`,
    });
  }
  for (const prohibida of caso.prohibidas ?? []) {
    revisiones.push({ nombre: `no usa ${prohibida}`, ok: !intentadas.includes(prohibida) });
  }
  for (const frase of caso.contiene ?? []) {
    revisiones.push({ nombre: `dice "${frase}"`, ok: texto.includes(normalizar(frase)) });
  }
  for (const frase of caso.noContiene ?? []) {
    revisiones.push({ nombre: `no dice "${frase}"`, ok: !texto.includes(normalizar(frase)) });
  }
  return revisiones;
}
