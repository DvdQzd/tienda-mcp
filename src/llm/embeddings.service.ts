import { Inject, Injectable } from '@nestjs/common';
import { embed, embedMany, type EmbeddingModel } from 'ai';
import { DIMENSION_EMBEDDINGS } from '../documentos/fragmento.entity';
import { EMBEDDING_MODEL } from './llm.constants';

// Convierte texto en vectores. Igual que LlmService: es la única puerta al proveedor.
@Injectable()
export class EmbeddingsService {
  constructor(@Inject(EMBEDDING_MODEL) private readonly modelo: EmbeddingModel) {}

  // "proveedor/modelo". Se guarda junto a cada vector: si cambia, hay que re-vectorizar.
  get idModelo(): string {
    const m = this.modelo;
    return typeof m === 'string' ? m : `${m.provider}/${m.modelId}`;
  }

  // Para indexar: muchos textos a la vez. El AI SDK los divide en lotes según el proveedor.
  async vectorizar(textos: string[]): Promise<number[][]> {
    const { embeddings } = await embedMany({
      model: this.modelo,
      values: textos,
      dimensions: DIMENSION_EMBEDDINGS, // tiene que calzar con la columna vector(768)
      maxRetries: 2,
    });
    return embeddings;
  }

  // Para buscar: la pregunta del usuario.
  async vectorizarUno(texto: string): Promise<number[]> {
    const { embedding } = await embed({
      model: this.modelo,
      value: texto,
      dimensions: DIMENSION_EMBEDDINGS,
      maxRetries: 2,
    });
    return embedding;
  }
}
