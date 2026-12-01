import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { Env } from '../config/env';
import type { Contexto } from './contexto';
import { redactar } from './redactar';

export type ResultadoTraza = 'ok' | 'error' | 'cortada' | 'esperando_aprobacion' | 'formato_invalido';

export interface NuevaTraza {
  contexto?: Contexto;
  operacion: 'generar' | 'transmitir' | 'conversar' | 'extraer';
  modelo: string;
  resultado: ResultadoTraza;
  error?: string;
  tokensEntrada?: number;
  tokensSalida?: number;
  duracionMs: number;
  pasos?: number;
  herramientas?: string[];
  vistaPrevia?: string; // ya redactada y acortada
}

export interface FiltroTrazas {
  limite?: number;
  resultado?: string;
  requestId?: string;
}

@Injectable()
export class TrazasService {
  private readonly logger = new Logger(TrazasService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // Nunca lanza: si guardar la traza falla, el cliente igual recibe su respuesta.
  async registrar(traza: NuevaTraza) {
    const entrada = traza.tokensEntrada ?? 0;
    const salida = traza.tokensSalida ?? 0;
    try {
      await this.db.query(
        `INSERT INTO trazas_llm (request_id, origen, operacion, modelo, resultado, error,
           tokens_entrada, tokens_salida, costo_usd, duracion_ms, pasos, herramientas, vista_previa)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          traza.contexto?.requestId ?? null,
          traza.contexto?.origen ?? null,
          traza.operacion,
          traza.modelo,
          traza.resultado,
          traza.error ? redactar(traza.error).slice(0, 500) : null,
          entrada,
          salida,
          this.costo(entrada, salida),
          Math.round(traza.duracionMs),
          traza.pasos ?? 1,
          traza.herramientas ?? [],
          traza.vistaPrevia ?? null,
        ],
      );
    } catch (error) {
      this.logger.warn(`No se pudo guardar la traza: ${(error as Error).message}`);
    }
    // Una línea por llamada en el log, con el request id para cruzarla con el resto.
    this.logger.log(
      `[${traza.contexto?.requestId ?? '-'}] ${traza.operacion} ${traza.resultado} ` +
        `${Math.round(traza.duracionMs)}ms ${entrada}+${salida} tokens`,
    );
  }

  // Costo en dólares según el precio configurado. null = no sabemos (mejor que inventar).
  costo(entrada: number, salida: number): number | null {
    const precioEntrada = this.config.get('PRECIO_ENTRADA_USD_MILLON', { infer: true });
    const precioSalida = this.config.get('PRECIO_SALIDA_USD_MILLON', { infer: true });
    if (precioEntrada === undefined || precioSalida === undefined) return null;
    return (entrada * precioEntrada + salida * precioSalida) / 1_000_000;
  }

  // Lo que mira el equipo cada mañana: volumen, errores, latencia y costo por tipo de llamada.
  async resumen(dias: number) {
    const desde = `now() - make_interval(days => $1)`;
    const grupos = await this.db.query(
      `SELECT operacion, origen, modelo,
              count(*)::int AS llamadas,
              (count(*) FILTER (WHERE resultado = 'error'))::int AS errores,
              (count(*) FILTER (WHERE resultado = 'cortada'))::int AS cortadas,
              sum(tokens_entrada)::int AS tokens_entrada,
              sum(tokens_salida)::int AS tokens_salida,
              sum(costo_usd)::float AS costo_usd,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY duracion_ms)::int AS p50_ms,
              percentile_cont(0.95) WITHIN GROUP (ORDER BY duracion_ms)::int AS p95_ms
         FROM trazas_llm
        WHERE creado > ${desde}
        GROUP BY operacion, origen, modelo
        ORDER BY costo_usd DESC NULLS LAST, llamadas DESC`,
      [dias],
    );
    const herramientas = await this.db.query(
      `SELECT herramienta, count(*)::int AS veces
         FROM trazas_llm, unnest(herramientas) AS herramienta
        WHERE creado > ${desde}
        GROUP BY herramienta
        ORDER BY veces DESC`,
      [dias],
    );
    const total = grupos.reduce(
      (acc: { llamadas: number; errores: number; costo_usd: number | null }, g: Record<string, number | null>) => ({
        llamadas: acc.llamadas + Number(g.llamadas),
        errores: acc.errores + Number(g.errores),
        costo_usd: g.costo_usd === null ? acc.costo_usd : (acc.costo_usd ?? 0) + Number(g.costo_usd),
      }),
      { llamadas: 0, errores: 0, costo_usd: null },
    );
    return { dias, total, grupos, herramientas };
  }

  // Las últimas llamadas, para investigar un caso puntual ("¿qué le pasó a este request?").
  async recientes({ limite = 50, resultado, requestId }: FiltroTrazas = {}) {
    const filas = await this.db.query(
      `SELECT id, creado, request_id, origen, operacion, modelo, resultado, error,
              tokens_entrada, tokens_salida, costo_usd::float AS costo_usd, duracion_ms,
              pasos, herramientas, vista_previa
         FROM trazas_llm
        WHERE ($1::text IS NULL OR resultado = $1)
          AND ($2::text IS NULL OR request_id = $2)
        ORDER BY id DESC
        LIMIT $3`,
      [resultado ?? null, requestId ?? null, Math.min(Math.max(limite, 1), 500)],
    );
    return filas;
  }
}
