import { Controller, UseGuards } from '@nestjs/common';
import { StreamableHttpController } from '@rekog/mcp-nest';
import { McpAccesoGuard } from './mcp-acceso.guard';

// POST/GET/DELETE /mcp como un controlador normal de Nest: así el guard corre
// antes de que cualquier mensaje MCP llegue a una herramienta.
@Controller('mcp')
@UseGuards(McpAccesoGuard)
export class McpHttpController extends StreamableHttpController {}
