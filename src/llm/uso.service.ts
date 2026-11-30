import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { LanguageModelUsage } from 'ai';
import { DataSource } from 'typeorm';
import type { Env } from '../config/env';

export class PresupuestoAgotadoError extends HttpException {
  constructor(presupuesto: number) {
    super(
      `Se agotó el presupuesto diario del asistente (${presupuesto} tokens). Vuelve mañana.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

// Cuenta los tokens gastados por día y frena el asistente al llegar al tope.
// La fecha es la del servidor de Postgres (current_date): configúrale la zona horaria.
@Injectable()
export class UsoService {
  private readonly logger = new Logger(UsoService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async hoy(): Promise<{ entrada: number; salida: number; total: number }> {
    const [fila] = await this.db.query(
      `SELECT tokens_entrada, tokens_salida FROM uso_diario WHERE fecha = current_date`,
    );
    const entrada = Number(fila?.tokens_entrada ?? 0);
    const salida = Number(fila?.tokens_salida ?? 0);
    return { entrada, salida, total: entrada + salida };
  }

  // Se llama ANTES de cada llamada al modelo.
  async verificar() {
    const presupuesto = this.config.get('PRESUPUESTO_TOKENS_DIARIO', { infer: true });
    if (!presupuesto) return;
    const { total } = await this.hoy();
    if (total >= presupuesto) throw new PresupuestoAgotadoError(presupuesto);
  }

  // Se llama DESPUÉS, con lo que reportó el proveedor. Un solo UPSERT atómico:
  // dos requests al mismo tiempo no se pisan el contador.
  async registrar(uso: LanguageModelUsage) {
    const entrada = uso.inputTokens ?? 0;
    const salida = uso.outputTokens ?? 0;
    if (entrada + salida === 0) return;
    await this.db.query(
      `INSERT INTO uso_diario (fecha, tokens_entrada, tokens_salida)
       VALUES (current_date, $1, $2)
       ON CONFLICT (fecha) DO UPDATE SET
         tokens_entrada = uso_diario.tokens_entrada + EXCLUDED.tokens_entrada,
         tokens_salida  = uso_diario.tokens_salida  + EXCLUDED.tokens_salida`,
      [entrada, salida],
    );
    this.logger.debug(`Uso: +${entrada} entrada, +${salida} salida`);
  }
}
