import { existsSync } from 'node:fs';
import { DynamicModule, Module } from '@nestjs/common';
import { MCP_HTTP_HANDLER, MCP_STRATEGY, McpStrategy, StreamableHttpTransport } from '@rekog/mcp-nest';
import { GitHubOAuthProvider, McpAuthModule } from '@rekog/mcp-nest-auth';
import { DATABASE_URL_DEV } from '../config/env';
import { McpAccesoGuard } from './mcp-acceso.guard';
import { McpHttpController } from './mcp-http.controller';

const TRANSPORTE_MCP = Symbol('TRANSPORTE_MCP');

// El servidor MCP: transporte HTTP, estrategia y (si hay credenciales) OAuth con GitHub.
// McpAuthModule solo tiene forRoot síncrono, así que la configuración se lee al importar
// AppModule, ANTES de que ConfigModule termine de cargar el .env (lo hace de forma asíncrona).
@Module({})
export class McpModule {
  static registrar(): DynamicModule {
    // Por eso cargamos el .env aquí mismo. loadEnvFile no pisa variables que ya existen,
    // así que la terminal, Docker o la plataforma de deploy siguen mandando.
    if (existsSync('.env')) process.loadEnvFile('.env');
    // Los defaults de Zod (env.ts) todavía no se aplicaron: se repiten aquí.
    const env = process.env;
    const urlPublica = (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
    // Sin las tres credenciales completas no se monta OAuth: así el error que ve quien
    // arranca es el de env.ts (en español, diciendo qué falta) y no el de la librería.
    const authActiva = Boolean(
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && (env.JWT_SECRET?.length ?? 0) >= 32,
    );
    const local = ['localhost', '127.0.0.1'].includes(new URL(urlPublica).hostname);

    const auth = authActiva
      ? [
          McpAuthModule.forRoot({
            provider: GitHubOAuthProvider,
            clientId: env.GITHUB_CLIENT_ID!,
            clientSecret: env.GITHUB_CLIENT_SECRET!,
            jwtSecret: env.JWT_SECRET!,
            serverUrl: urlPublica,
            resource: `${urlPublica}/mcp`, // los tokens solo sirven para este servidor
            // Con NODE_ENV=production (lo fija el Dockerfile) la librería usa cookies Secure igual.
            cookieSecure: urlPublica.startsWith('https://'),
            // Pantalla de consentimiento: muestra qué cliente pide acceso y a qué dominio vuelve.
            // Sin ella, alguien podría registrar un cliente con su propio redirect_uri y mandarle el
            // link de login a alguien del equipo que ya autorizó la app en GitHub (y quedarse con el token).
            consent: { enabled: true },
            storeConfiguration:
              env.OAUTH_STORE === 'postgres'
                ? {
                    type: 'typeorm',
                    // Conexión propia con tablas prefijadas (rekog_mcp_auth_*): no toca las nuestras.
                    // synchronize crea esas tablas al arrancar; fija la versión de la librería
                    // para que una actualización no las cambie sin aviso.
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
        // En local, solo se aceptan pedidos desde páginas de localhost (o sin Origin, como Claude
        // Code o el Inspector): una página cualquiera abierta en tu navegador no puede llamar a /mcp.
        // En producción protege OAuth.
        {
          provide: TRANSPORTE_MCP,
          useFactory: () => new StreamableHttpTransport(local ? { security: { allowedOrigins: 'localhost' } } : {}),
        },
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
