import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule, mcp } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  mcp.setHttpAdapter(app.getHttpAdapter());
  app.connectMicroservice({ strategy: mcp });
  await app.startAllMicroservices(); // primero monta /mcp...

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port); // ...y después escucha (REST + MCP en el mismo puerto)
  console.log(`API REST: http://localhost:${port}/productos`);
  console.log(`MCP:      http://localhost:${port}/mcp`);
}
void bootstrap();
