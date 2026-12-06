import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { LanguageModelV4Content, LanguageModelV4GenerateResult } from '@ai-sdk/provider';
import type { MockEmbeddingModelV4, MockLanguageModelV4 } from 'ai/test';
import IORedis from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { DocumentosService } from '../src/documentos/documentos.service';
import { crearEmbeddingsMock } from '../src/llm/embeddings-mock';
import { EMBEDDING_MODEL, LLM_MODEL } from '../src/llm/llm.constants';
import { crearModeloMock } from '../src/llm/modelo-mock';
import { ProductosVectorizacion } from '../src/productos/productos-vectorizacion.service';
import { ProductosSeed } from '../src/productos/productos.seed';
import { PedidosSeed } from '../src/postventa/pedidos.seed';

export const CLAVE_EQUIPO = 'clave-del-equipo-para-tests';

// Levanta la app completa contra tienda_test, reemplazando solo los modelos,
// y deja la base en un estado conocido: catálogo de demo + políticas indexadas.
export async function crearApp(
  opciones: {
    modelo?: MockLanguageModelV4;
    embeddings?: MockEmbeddingModelV4;
    vectorizarProductos?: boolean;
  } = {},
) {
  // Colas vacías: ningún job de un test anterior se procesa en este.
  // maxRetriesPerRequest: 0: si Redis no está, el test falla al tiro en vez de quedarse colgado.
  const redis = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: 0 });
  try {
    await redis.flushdb();
  } catch (error) {
    throw new Error(`Redis no responde en ${process.env.REDIS_URL} (¿docker compose up -d?): ${(error as Error).message}`);
  } finally {
    redis.disconnect();
  }

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(LLM_MODEL)
    .useValue(opciones.modelo ?? crearModeloMock())
    .overrideProvider(EMBEDDING_MODEL)
    .useValue(opciones.embeddings ?? crearEmbeddingsMock())
    .compile();
  const app: INestApplication = moduleRef.createNestApplication();
  await configurarApp(app, { shutdownHooks: false }); // la misma configuración que main.ts
  await app.init();

  await app
    .get(DataSource)
    .query(
      'TRUNCATE productos, documentos, fragmentos, conversaciones, mensajes, uso_diario, trazas_llm, pedidos, items_pedido, solicitudes_postventa, notificaciones, avisos_pendientes, ajustes_stock RESTART IDENTITY CASCADE',
    );
  await app.get(ProductosSeed).sembrar();
  await app.get(PedidosSeed).sembrar();
  await app.get(DocumentosService).indexarCarpeta();
  if (opciones.vectorizarProductos) await app.get(ProductosVectorizacion).backfill();

  return { app, http: request(app.getHttpServer()) };
}

const uso = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

export const texto = (text: string): LanguageModelV4GenerateResult => ({
  content: [{ type: 'text', text }],
  finishReason: { unified: 'stop', raw: undefined },
  usage: uso,
  warnings: [],
});

let id = 0;
export const llamar = (toolName: string, input: object): LanguageModelV4GenerateResult => ({
  content: [
    { type: 'tool-call', toolCallId: `c${++id}`, toolName, input: JSON.stringify(input) },
  ] as LanguageModelV4Content[],
  finishReason: { unified: 'tool-calls', raw: undefined },
  usage: uso,
  warnings: [],
});
