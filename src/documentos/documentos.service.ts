import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { DataSource } from 'typeorm';
import { EmbeddingsService } from '../llm/embeddings.service';
import { Documento } from './documento.entity';
import { fragmentar } from './fragmentar';
import { Fragmento } from './fragmento.entity';

export interface ResultadoBusqueda {
  titulo: string;
  slug: string;
  texto: string;
  distancia: number; // 0 = idéntico, 2 = opuesto (distancia coseno)
}

// Sobre esta distancia, el fragmento se considera irrelevante.
// Depende del modelo de embeddings: calíbralo con preguntas reales.
const DISTANCIA_MAXIMA = 0.8;

export const CARPETA_POLITICAS = join(process.cwd(), 'docs', 'politicas');

@Injectable()
export class DocumentosService {
  private readonly logger = new Logger(DocumentosService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly embeddings: EmbeddingsService,
  ) {}

  // Vectoriza un documento y reemplaza sus fragmentos anteriores, todo en una transacción:
  // si algo falla a mitad de camino, el documento queda como estaba.
  async indexar(slug: string, markdown: string) {
    const { titulo, fragmentos } = fragmentar(markdown);
    const vectores = await this.embeddings.vectorizar(fragmentos); // fuera de la transacción

    await this.db.transaction(async (tx) => {
      await tx.upsert(Documento, { slug, titulo, embeddingModelo: this.embeddings.idModelo }, ['slug']);
      const documento = await tx.findOneByOrFail(Documento, { slug });
      await tx.delete(Fragmento, { documento: { id: documento.id } });
      await tx.insert(
        Fragmento,
        fragmentos.map((texto, orden) => ({
          documento,
          orden,
          texto,
          embedding: vectores[orden],
        })),
      );
    });
    this.logger.log(`Indexado "${titulo}" (${fragmentos.length} fragmentos)`);
    return { slug, titulo, fragmentos: fragmentos.length };
  }

  async indexarCarpeta(carpeta = CARPETA_POLITICAS) {
    const archivos = (await readdir(carpeta)).filter((a) => a.endsWith('.md')).sort();
    const resultados = [];
    for (const archivo of archivos) {
      const markdown = await readFile(join(carpeta, archivo), 'utf8');
      resultados.push(await this.indexar(basename(archivo, '.md'), markdown));
    }
    // Una política borrada o renombrada no debe seguir apareciendo en las respuestas.
    // (Los fragmentos se borran en cascada.)
    const vigentes = archivos.map((a) => basename(a, '.md'));
    await this.db.query(`DELETE FROM documentos WHERE slug <> ALL($1::text[])`, [vigentes]);
    return resultados;
  }

  // El documento completo, para exponerlo como resource de MCP.
  // El slug se valida antes de armar la ruta: "../../.env" nunca llega a readFile.
  async leer(slug: string): Promise<string | null> {
    if (!/^[a-z0-9-]+$/.test(slug)) return null;
    try {
      return await readFile(join(CARPETA_POLITICAS, `${slug}.md`), 'utf8');
    } catch {
      return null;
    }
  }

  async listar() {
    return (await readdir(CARPETA_POLITICAS))
      .filter((a) => a.endsWith('.md'))
      .map((a) => basename(a, '.md'))
      .sort();
  }

  // Búsqueda semántica: los k fragmentos más cercanos a la pregunta.
  async buscar(pregunta: string, k = 4): Promise<ResultadoBusqueda[]> {
    const vector = await this.embeddings.vectorizarUno(pregunta);
    const filas: ResultadoBusqueda[] = await this.db.query(
      `SELECT d.titulo, d.slug, f.texto, f.embedding <=> $1 AS distancia
         FROM fragmentos f
         JOIN documentos d ON d.id = f.documento_id
        ORDER BY f.embedding <=> $1
        LIMIT $2`,
      [`[${vector.join(',')}]`, k],
    );
    return filas
      .map((f) => ({ ...f, distancia: Number(f.distancia) }))
      .filter((f) => f.distancia <= DISTANCIA_MAXIMA);
  }

  // Documentos indexados con otro modelo de embeddings (o nunca indexados).
  async desactualizados() {
    const repo = this.db.getRepository(Documento);
    const total = await repo.count();
    const conOtroModelo = await repo
      .createQueryBuilder('d')
      .where('d.embedding_modelo IS DISTINCT FROM :modelo', { modelo: this.embeddings.idModelo })
      .getCount();
    return total === 0 || conOtroModelo > 0;
  }
}
