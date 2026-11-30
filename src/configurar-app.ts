import type { INestApplication } from '@nestjs/common';
import { MCP_STRATEGY, type McpStrategy } from '@rekog/mcp-nest';
import cookieParser from 'cookie-parser';

// Lo que necesita la app antes de escuchar. La usan main.ts y los tests, así
// los tests prueban exactamente la misma configuración que producción.
export async function configurarApp(app: INestApplication, { shutdownHooks = true } = {}) {
  // Detrás de un proxy (Railway, Render, Fly, un load balancer): confiar en
  // X-Forwarded-Proto para saber que la conexión original era https.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  // OAuth guarda el estado del login en una cookie.
  app.use(cookieParser());
  // Cierra conexiones (Postgres, Redis, workers) ordenadamente al recibir SIGTERM en un deploy.
  if (shutdownHooks) app.enableShutdownHooks();

  const mcp = app.get<McpStrategy>(MCP_STRATEGY);
  mcp.setHttpAdapter(app.getHttpAdapter());
  app.connectMicroservice({ strategy: mcp });
  await app.startAllMicroservices();
}
