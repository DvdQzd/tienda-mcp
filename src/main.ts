import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule, mcp } from './app.module';
import type { Env } from './config/env';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Con Ctrl+C o SIGTERM, cierra en orden: los workers terminan sus jobs en curso
  // y después se cierran Redis y Postgres. Sin esto, el proceso muere de golpe.
  app.enableShutdownHooks();
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  mcp.setHttpAdapter(app.getHttpAdapter());
  app.connectMicroservice({ strategy: mcp });
  await app.startAllMicroservices(); // primero monta /mcp...

  const port = config.get('PORT', { infer: true });
  await app.listen(port); // ...y después escucha (REST + MCP en el mismo puerto)
  console.log(`API REST: http://localhost:${port}/productos`);
  console.log(`MCP:      http://localhost:${port}/mcp`);
  console.log(`IA:       ${config.get('AI_PROVIDER', { infer: true })}`);
}
void bootstrap();
