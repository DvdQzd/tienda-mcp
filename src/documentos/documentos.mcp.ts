import { Payload, RpcException } from '@nestjs/microservices';
import { McpController, Prompt, ResourceTemplate, Tool } from '@rekog/mcp-nest';
import { z } from 'zod';
import { DEFINICION_BUSCAR_POLITICAS } from './documentos.herramientas';
import { DocumentosService } from './documentos.service';

@McpController()
export class DocumentosMcp {
  constructor(private readonly documentos: DocumentosService) {}

  // Tool: el modelo decide cuándo buscar.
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

  // Resource: el usuario (o la app) elige qué documento adjuntar a la conversación.
  // En Claude aparece como un archivo que se puede agregar al chat.
  @ResourceTemplate({
    name: 'politica',
    title: 'Política de la tienda',
    uriTemplate: 'politica://{slug}',
    description: 'Una política completa: despacho, cambios-y-devoluciones, cuidado-de-prendas, guia-de-tallas o medios-de-pago.',
    mimeType: 'text/markdown',
  })
  async politica(@Payload() { uri, slug }: { uri: string; slug: string }) {
    const markdown = await this.documentos.leer(slug);
    if (markdown === null) {
      const disponibles = (await this.documentos.listar()).join(', ');
      // RpcException: el mensaje llega al cliente. Un Error común se oculta como "Internal server error".
      throw new RpcException(`No existe la política "${slug}". Disponibles: ${disponibles}`);
    }
    return { contents: [{ uri, mimeType: 'text/markdown', text: markdown }] };
  }

  // Prompt: una plantilla que el usuario elige en el cliente (en Claude, desde el menú "+").
  @Prompt({
    name: 'responder_cliente',
    title: 'Responder a un cliente',
    description: 'Redacta la respuesta a un mensaje de un cliente, con datos reales de stock y políticas.',
    parameters: z.object({
      mensaje: z.string().describe('El mensaje del cliente, tal como llegó'),
    }),
  })
  responderCliente(@Payload() { mensaje }: { mensaje: string }) {
    return {
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text:
              'Redacta la respuesta a este mensaje de un cliente de la tienda. ' +
              'Usa las herramientas para revisar productos, stock y políticas; no inventes datos. ' +
              'Responde en español de Chile, breve y amable, y menciona la política en la que te basas.\n\n' +
              `Mensaje del cliente:\n${mensaje}`,
          },
        },
      ],
    };
  }
}
