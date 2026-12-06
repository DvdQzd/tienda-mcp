import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { Queue } from 'bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { Repository } from 'typeorm';
import { COLA_VECTORIZACION, usarCola } from '../colas/colas.module';
import { EmbeddingsService } from '../llm/embeddings.service';
import { Producto, type Categoria, type Talla } from './producto.entity';

export const EVENTO_TEXTO_CAMBIADO = 'producto.texto-cambiado';

// Qué se vectoriza: lo que describe al producto. Precio, stock y talla NO:
// cambian seguido, no tienen "significado" y se filtran mejor con SQL.
export function textoParaEmbedding(
  p: Pick<Producto, 'nombre' | 'categoria' | 'color' | 'descripcion'>,
): string {
  return `${p.nombre} (${p.categoria}, color ${p.color}). ${p.descripcion}`;
}

export function hashTexto(texto: string, modelo: string): string {
  return createHash('sha256').update(`${modelo}\n${texto}`).digest('hex');
}

export interface FiltrosRecomendacion {
  categoria?: Categoria;
  talla?: Talla;
  precioMaxClp?: number;
  soloConStock?: boolean;
}

export interface LineaRecomendada {
  nombre: string;
  descripcion: string;
  precioClp: number;
  distancia: number;
  opciones: { sku: string; color: string; talla: Talla; stock: number }[];
}

const DISTANCIA_MAXIMA = 0.85; // calíbralo con tu modelo de embeddings

@Injectable()
export class ProductosVectorizacion {
  private readonly logger = new Logger(ProductosVectorizacion.name);

  constructor(
    @InjectRepository(Producto) private readonly repo: Repository<Producto>,
    private readonly embeddings: EmbeddingsService,
    @InjectQueue(COLA_VECTORIZACION) private readonly cola: Queue<{ sku: string }>,
  ) {}

  // "proveedor/modelo": si cambia, todas las filas quedan pendientes.
  get modelo(): string {
    return this.embeddings.idModelo;
  }

  // Pendiente = sin embedding, o vectorizado con otro modelo.
  private pendientes() {
    return this.repo
      .createQueryBuilder('p')
      .where('(p.embedding IS NULL OR p.embedding_modelo IS DISTINCT FROM :modelo)', {
        modelo: this.modelo,
      });
  }

  async estado() {
    const [total, pendientes] = await Promise.all([this.repo.count(), this.pendientes().getCount()]);
    return { modelo: this.modelo, total, vectorizados: total - pendientes, pendientes };
  }

  // Backfill: vectoriza todo lo pendiente, por lotes.
  // - Paginación por llave (sku > último), no OFFSET: no se salta filas aunque cambien.
  // - Cada lote se guarda en su propia transacción: si se cae a la mitad, lo hecho queda,
  //   y volver a correrlo sigue desde donde quedó (solo toma lo pendiente).
  async backfill({ tamanoLote = 50 } = {}) {
    let ultimoSku = '';
    let procesados = 0;
    let lotes = 0;
    for (;;) {
      const lote = await this.pendientes()
        .andWhere('p.sku > :ultimoSku', { ultimoSku })
        .orderBy('p.sku')
        .limit(tamanoLote)
        .getMany();
      if (lote.length === 0) break;

      await this.vectorizarYGuardar(lote);
      procesados += lote.length;
      lotes += 1;
      ultimoSku = lote.at(-1)!.sku;
      this.logger.log(`Lote ${lotes}: ${procesados} productos vectorizados (hasta ${ultimoSku})`);
    }
    return { modelo: this.modelo, procesados, lotes };
  }

  // Sincronización incremental: un producto cuyo texto cambió.
  async sincronizar(sku: string) {
    const producto = await this.pendientes().andWhere('p.sku = :sku', { sku }).getOne();
    if (producto) await this.vectorizarYGuardar([producto]);
  }

  // El evento solo encola: la vectorización corre en un worker con reintentos (módulo 6).
  // - deduplication: mientras el job espera en la cola, otra edición del mismo producto no crea otro.
  // - keepLastIfActive: si llega una edición mientras el job corre, se agenda otro al terminar.
  // Si se agotan los reintentos, o Redis no está para encolar, el producto queda pendiente
  // y el backfill lo arregla.
  @OnEvent(EVENTO_TEXTO_CAMBIADO, { async: true })
  async alCambiarTexto({ sku }: { sku: string }) {
    try {
      await usarCola(this.cola, () =>
        this.cola.add(
          'sincronizar',
          { sku },
          {
            deduplication: { id: `producto:${sku}`, keepLastIfActive: true },
            attempts: 5,
            backoff: { type: 'exponential', delay: 2_000 }, // 2 s, 4 s, 8 s, 16 s
            removeOnComplete: true,
            removeOnFail: { age: 7 * 24 * 3600 }, // los fallidos se guardan una semana para revisarlos
          },
        ),
      );
    } catch (error) {
      this.logger.warn(`No se pudo encolar la vectorización de ${sku}: ${(error as Error).message}`);
    }
  }

  private async vectorizarYGuardar(productos: Producto[]) {
    const textos = productos.map(textoParaEmbedding);
    const vectores = await this.embeddings.vectorizar(textos); // fuera de la transacción
    await this.repo.manager.transaction(async (tx) => {
      for (const [i, p] of productos.entries()) {
        // Escritura optimista: solo si el texto sigue siendo el que se vectorizó.
        // Si alguien lo editó mientras esperábamos al proveedor, este vector ya no sirve.
        await tx.update(
          Producto,
          { sku: p.sku, nombre: p.nombre, descripcion: p.descripcion, categoria: p.categoria, color: p.color },
          {
            embedding: vectores[i],
            embeddingHash: hashTexto(textos[i], this.modelo),
            embeddingModelo: this.modelo,
          },
        );
      }
    });
  }

  // Búsqueda híbrida: SQL filtra lo exacto (talla, precio, stock) y pgvector ordena por
  // significado. Se agrupa por línea de producto para no devolver 8 tallas de lo mismo.
  async buscar(descripcion: string, filtros: FiltrosRecomendacion = {}, maxLineas = 3) {
    const vector = await this.embeddings.vectorizarUno(descripcion);
    const consulta = this.repo
      .createQueryBuilder('p')
      .select('p.sku', 'sku')
      .addSelect('p.nombre', 'nombre')
      .addSelect('p.descripcion', 'descripcion')
      .addSelect('p.talla', 'talla')
      .addSelect('p.color', 'color')
      .addSelect('p.precio_clp', 'precioClp')
      .addSelect('p.stock', 'stock')
      .addSelect('p.embedding <=> :vector', 'distancia')
      .where('p.embedding IS NOT NULL')
      // Solo vectores del modelo actual: compararlos con otro modelo no tiene sentido
      // (mientras corre el backfill tras un cambio de modelo, esos productos no aparecen).
      .andWhere('p.embedding_modelo = :modelo', { modelo: this.embeddings.idModelo })
      .orderBy('distancia')
      .addOrderBy('p.sku')
      .limit(40)
      .setParameter('vector', `[${vector.join(',')}]`);
    if (filtros.categoria) consulta.andWhere('p.categoria = :categoria', filtros);
    if (filtros.talla) consulta.andWhere('p.talla = :talla', filtros);
    if (filtros.precioMaxClp !== undefined) consulta.andWhere('p.precio_clp <= :precioMaxClp', filtros);
    if (filtros.soloConStock) consulta.andWhere('p.stock > 0');

    const filas = await consulta.getRawMany<{
      sku: string;
      nombre: string;
      descripcion: string;
      talla: Talla;
      color: string;
      precioClp: number;
      stock: number;
      distancia: string;
    }>();
    const lineas = new Map<string, LineaRecomendada>();
    for (const fila of filas) {
      const distancia = Number(fila.distancia);
      if (distancia > DISTANCIA_MAXIMA) continue;
      const linea = lineas.get(fila.nombre) ?? {
        nombre: fila.nombre,
        descripcion: fila.descripcion,
        precioClp: fila.precioClp,
        distancia,
        opciones: [],
      };
      linea.opciones.push({ sku: fila.sku, color: fila.color, talla: fila.talla, stock: fila.stock });
      lineas.set(fila.nombre, linea);
    }
    return [...lineas.values()].slice(0, maxLineas);
  }
}
