import { DynamicModule, Module } from '@nestjs/common';
import { MCP_HTTP_HANDLER, MCP_STRATEGY, McpStrategy, StreamableHttpTransport } from '@rekog/mcp-nest';
import { GitHubOAuthProvider, McpAuthModule } from '@rekog/mcp-nest-auth';
import { DATABASE_URL_DEV } from '../config/env';
import { McpAccesoGuard } from './mcp-acceso.guard';
import { McpHttpController } from './mcp-http.controller';

const TRANSPORTE_MCP = Symbol('TRANSPORTE_MCP');

// El servidor MCP: transporte HTTP, estrategia y (si hay credenciales) OAuth con GitHub.
// Se registra en AppModule DESPUÉS de ConfigModule.forRoot(): McpAuthModule solo tiene
// forRoot síncrono, así que lee el entorno en este momento (con el .env ya cargado).
@Module({})
export class McpModule {
  static registrar(): DynamicModule {
    // process.env ya tiene el .env, pero no los defaults de Zod: se repiten aquí.
    const env = process.env;
    const urlPublica = (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
    const authActiva = Boolean(env.GITHUB_CLIENT_ID);

    const auth = authActiva
      ? [
          McpAuthModule.forRoot({
            provider: GitHubOAuthProvider,
            clientId: env.GITHUB_CLIENT_ID!,
            clientSecret: env.GITHUB_CLIENT_SECRET!,
            jwtSecret: env.JWT_SECRET!,
            serverUrl: urlPublica,
            resource: `${urlPublica}/mcp`, // los tokens solo sirven para este servidor
            cookieSecure: urlPublica.startsWith('https://'),
            storeConfiguration:
              env.OAUTH_STORE === 'postgres'
                ? {
                    type: 'typeorm',
                    // Conexión propia con tablas prefijadas (rekog_mcp_auth_*): no toca las nuestras.
                    options: { type: 'postgres', url: env.DATABASE_URL || DATABASE_URL_DEV, synchronize: true },
                  }
                : { type: 'memory' },
          }),
        ]
      : [];

    return {
      module: McpModule,
      imports: auth,
      controllers: [McpHttpController],
      providers: [
        // Una estrategia por app (no un singleton de módulo): cada test levanta la suya.
        { provide: TRANSPORTE_MCP, useFactory: () => new StreamableHttpTransport() },
        {
          provide: MCP_STRATEGY,
          inject: [TRANSPORTE_MCP],
          useFactory: (transporte: StreamableHttpTransport) =>
            new McpStrategy({ name: 'tienda-mcp', version: '1.0.0', transports: [transporte] }),
        },
        // Leer httpHandlers le dice al transporte que la ruta la monta nuestro controlador
        // (con guards), no él solo por fuera del pipeline de Nest.
        {
          provide: MCP_HTTP_HANDLER,
          inject: [TRANSPORTE_MCP],
          useFactory: (transporte: StreamableHttpTransport) => transporte.httpHandlers,
        },
        { provide: 'MCP_AUTH_ACTIVA', useValue: authActiva },
        McpAccesoGuard,
      ],
      exports: [MCP_STRATEGY],
    };
  }
}
