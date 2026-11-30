import { Payload } from '@nestjs/microservices';
import { McpController, Tool } from '@rekog/mcp-nest';
import { DEFINICION_BUSCAR_POLITICAS } from './documentos.herramientas';
import { DocumentosService } from './documentos.service';

@McpController()
export class DocumentosMcp {
  constructor(private readonly documentos: DocumentosService) {}

  @Tool({
    name: 'buscar_politicas',
    description: DEFINICION_BUSCAR_POLITICAS.descripcion,
    parameters: DEFINICION_BUSCAR_POLITICAS.schema,
    annotations: { readOnlyHint: true },
  })
  async buscarPoliticas(@Payload() { pregunta }: { pregunta: string }) {
    const resultados = await this.documentos.buscar(pregunta);
    const texto = resultados.length
      ? resultados.map((r) => `## ${r.titulo}\n${r.texto}`).join('\n\n')
      : 'No encontré nada sobre eso en las políticas de la tienda.';
    return { content: [{ type: 'text' as const, text: texto }] };
  }
}
