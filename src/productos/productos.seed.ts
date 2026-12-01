import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Env } from '../config/env';
import { PRODUCTOS_INICIALES } from './datos-iniciales';
import { Producto } from './producto.entity';
import { ProductosVectorizacion } from './productos-vectorizacion.service';

// Al arrancar: agrega los productos de demo que falten (no pisa los existentes) y, si está activado,
// vectoriza en segundo plano lo pendiente (sin bloquear el arranque de la API).
@Injectable()
export class ProductosSeed implements OnApplicationBootstrap {
  private readonly logger = new Logger(ProductosSeed.name);

  constructor(
    @InjectRepository(Producto) private readonly repo: Repository<Producto>,
    private readonly vectorizacion: ProductosVectorizacion,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async onApplicationBootstrap() {
    // En una tienda real (SEMBRAR_DATOS_DEMO=false) no se agregan productos de demo.
    if (this.config.get('SEMBRAR_DATOS_DEMO', { infer: true })) await this.sembrar();
    if (this.config.get('VECTORIZAR_AL_ARRANCAR', { infer: true })) {
      void this.vectorizacion
        .backfill()
        .catch((error: Error) => this.logger.warn(`Backfill al arrancar falló: ${error.message}`));
    }
  }

  // ON CONFLICT DO NOTHING: si vienes del módulo 5a, agrega solo el catálogo ampliado.
  // updateEntity(false): sin esto, TypeORM pide RETURNING de las columnas con default y copia
  // el resultado en PRODUCTOS_INICIALES por posición. Las filas que ya existían no vuelven,
  // así que las descripciones quedarían corridas en memoria para la próxima siembra.
  async sembrar() {
    const antes = await this.repo.count();
    await this.repo
      .createQueryBuilder()
      .insert()
      .values(PRODUCTOS_INICIALES)
      .orIgnore()
      .updateEntity(false)
      .execute();
    const nuevos = (await this.repo.count()) - antes;
    if (nuevos > 0) this.logger.log(`Catálogo de demo: ${nuevos} productos nuevos`);
  }
}
