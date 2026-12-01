import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Env } from '../config/env';

// Control de acceso mínimo: una clave compartida del equipo para la API y el chat.
// MCP no la usa: desde el módulo 7 tiene usuarios reales con OAuth.
@Injectable()
export class AccesoService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  esEquipo(claveRecibida: string | undefined): boolean {
    const clave = this.config.get('STAFF_API_KEY', { infer: true });
    if (!clave || !claveRecibida) return false;
    // Comparación en tiempo constante (con hash para igualar largos).
    const a = createHash('sha256').update(claveRecibida).digest();
    const b = createHash('sha256').update(clave).digest();
    return timingSafeEqual(a, b);
  }
}
