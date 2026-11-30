import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import type { Env } from './config/env';
import { configurarApp } from './configurar-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  await configurarApp(app);

  const port = config.get('PORT', { infer: true });
  await app.listen(port); // REST + MCP + OAuth en el mismo puerto
  const url = config.get('PUBLIC_URL', { infer: true });
  console.log(`API REST: ${url}/productos`);
  console.log(`MCP:      ${url}/mcp ${config.get('GITHUB_CLIENT_ID') ? '(OAuth con GitHub)' : '(sin autenticación)'}`);
  console.log(`IA:       ${config.get('AI_PROVIDER', { infer: true })}`);
}
void bootstrap();
