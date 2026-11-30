import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PRODUCTOS_INICIALES } from './datos-iniciales';
import { Producto } from './producto.entity';

// Carga el catálogo de demo la primera vez (tabla vacía). No pisa datos existentes.
@Injectable()
export class ProductosSeed implements OnApplicationBootstrap {
  private readonly logger = new Logger(ProductosSeed.name);

  constructor(@InjectRepository(Producto) private readonly repo: Repository<Producto>) {}

  async onApplicationBootstrap() {
    if ((await this.repo.count()) === 0) await this.sembrar();
  }

  async sembrar() {
    await this.repo.save(PRODUCTOS_INICIALES.map((p) => this.repo.create(p)));
    this.logger.log(`Catálogo de demo cargado (${PRODUCTOS_INICIALES.length} productos)`);
  }
}
