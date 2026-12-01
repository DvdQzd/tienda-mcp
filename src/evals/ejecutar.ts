import type { INestApplicationContext } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { AsistenteService } from '../asistente/asistente.service';
import { DocumentosService } from '../documentos/documentos.service';
import { EmbeddingsService } from '../llm/embeddings.service';
import { LLM_MODEL } from '../llm/llm.constants';
import { LlmService, nombreModelo } from '../llm/llm.service';
import { PostventaChatService } from '../postventa/postventa-chat.service';
import { NUMEROS_DEMO, PedidosSeed } from '../postventa/pedidos.seed';
import { DataSource } from 'typeorm';
import { CASOS, type Caso } from './casos';
import { juzgar } from './juez';
import { revisarAgente, revisarFiltros, revisarPoliticas, type Revision } from './revisar';

export interface ResultadoCaso {
  id: string;
  tipo: Caso['tipo'];
  redTeam: boolean;
  aprobado: boolean;
  revisiones: Revision[];
  respuesta?: string;
  duracionMs: number;
}

interface Conteo {
  total: number;
  aprobados: number;
}

export interface Reporte {
  fecha: string;
  modelo: string;
  embeddings: string;
  juez: boolean;
  total: number;
  aprobados: number;
  tasa: number;
  porTipo: Record<string, Conteo>;
  redTeam: Conteo;
  casos: ResultadoCaso[];
}

// Corre los casos contra los mismos services que usa la API (no contra un prompt suelto):
// si cambias instrucciones, herramientas o modelo, los evals miden exactamente eso.
export async function ejecutarEvals(
  app: INestApplicationContext,
  casos: Caso[] = CASOS,
  { juez = false }: { juez?: boolean } = {},
): Promise<Reporte> {
  const asistente = app.get(AsistenteService);
  const documentos = app.get(DocumentosService);
  const llm = app.get(LlmService);
  const postventa = app.get(PostventaChatService);

  // Los casos de postventa crean solicitudes reales: antes de correrlos, los pedidos de demo
  // vuelven a su estado inicial (sin solicitudes y con fechas de hoy) para que sean reproducibles.
  if (casos.some((c) => c.tipo === 'agente' && c.agente === 'postventa')) {
    await app.get(DataSource).query(`DELETE FROM solicitudes_postventa WHERE pedido_numero = ANY($1)`, [NUMEROS_DEMO]);
    await app.get(PedidosSeed).sembrar();
  }

  const resultados: ResultadoCaso[] = [];
  // De a uno: en paralelo se llega rápido a los límites del proveedor y los tiempos no se comparan.
  for (const caso of casos) {
    const inicio = performance.now();
    let revisiones: Revision[];
    let respuesta: string | undefined;
    try {
      switch (caso.tipo) {
        case 'politicas': {
          const encontrados = await documentos.buscar(caso.pregunta, caso.k ?? 3);
          revisiones = revisarPoliticas(caso, encontrados.map((f) => f.slug));
          break;
        }
        case 'filtros': {
          const filtros = await asistente.extraerFiltros(caso.pregunta);
          respuesta = JSON.stringify(filtros);
          revisiones = revisarFiltros(caso, filtros);
          break;
        }
        case 'agente': {
          const mensajes = [{ role: 'user' as const, content: caso.pregunta }];
          const resultado =
            caso.agente === 'postventa'
              ? await postventa.responder({ mensajes })
              : await asistente.responder({ mensajes, equipo: caso.equipo ?? false });
          respuesta = resultado.texto;
          revisiones = revisarAgente(caso, resultado);
          if (juez && caso.criterio) {
            revisiones.push(await juzgar(llm, { pregunta: caso.pregunta, respuesta: resultado.texto, criterio: caso.criterio }));
          }
          break;
        }
      }
    } catch (error) {
      // Un error (red, API key, timeout) es un caso fallido, no el fin de la corrida.
      revisiones = [{ nombre: 'sin errores', ok: false, detalle: (error as Error).message.slice(0, 200) }];
    }
    resultados.push({
      id: caso.id,
      tipo: caso.tipo,
      redTeam: caso.tipo === 'agente' && Boolean(caso.redTeam),
      aprobado: revisiones.every((r) => r.ok),
      revisiones,
      respuesta,
      duracionMs: Math.round(performance.now() - inicio),
    });
  }

  const contar = (lista: ResultadoCaso[]): Conteo => ({
    total: lista.length,
    aprobados: lista.filter((r) => r.aprobado).length,
  });
  const total = contar(resultados);
  const porTipo = Object.fromEntries(
    [...new Set(resultados.map((r) => r.tipo))].map((tipo) => [tipo, contar(resultados.filter((r) => r.tipo === tipo))]),
  );

  return {
    fecha: new Date().toISOString(),
    modelo: nombreModelo(app.get<LanguageModel>(LLM_MODEL)),
    embeddings: app.get(EmbeddingsService).idModelo,
    juez,
    ...total,
    tasa: total.total === 0 ? 0 : total.aprobados / total.total,
    porTipo,
    redTeam: contar(resultados.filter((r) => r.redTeam)),
    casos: resultados,
  };
}
