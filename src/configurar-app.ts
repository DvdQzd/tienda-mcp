import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MCP_STRATEGY, type McpStrategy } from '@rekog/mcp-nest';
import cookieParser from 'cookie-parser';
import { middlewareContexto } from './observabilidad/contexto';

// Lo que necesita la app antes de escuchar. La usan main.ts y los tests, así
// los tests prueban exactamente la misma configuración que producción.
export async function configurarApp(app: INestApplication, { shutdownHooks = true } = {}) {
  // Detrás de un proxy (Railway, Render, Fly, un load balancer), req.ip sale de X-Forwarded-For:
  // es la IP que usa el límite por IP del asistente (módulo 8). TRUST_PROXY=0 sin proxy delante.
  app.getHttpAdapter().getInstance().set('trust proxy', app.get(ConfigService).get<number>('TRUST_PROXY'));
  // Primero de todo: cada request recibe un id que acompaña a sus logs y trazas (módulo 8).
  app.use(middlewareContexto);
  // OAuth guarda el estado del login en una cookie.
  app.use(cookieParser());
  // Cierra conexiones (Postgres, Redis, workers) ordenadamente al recibir SIGTERM en un deploy.
  if (shutdownHooks) app.enableShutdownHooks();

  const mcp = app.get<McpStrategy>(MCP_STRATEGY);
  mcp.setHttpAdapter(app.getHttpAdapter());
  app.connectMicroservice({ strategy: mcp });
  await app.startAllMicroservices();
}
