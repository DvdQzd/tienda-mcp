import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { McpAuthJwtGuard } from '@rekog/mcp-nest-auth';
import type { Request } from 'express';
import type { Env } from '../config/env';

export const ROL_EQUIPO = 'equipo';

// 1. Valida el access token (McpAuthJwtGuard): sin token o con uno inválido → 401
//    con el header que le indica al cliente dónde autenticarse.
// 2. Asigna roles: los usuarios de GitHub listados en EQUIPO_GITHUB reciben "equipo".
// Sin OAuth configurado (desarrollo local), deja pasar sin usuario: las herramientas
// con @ToolRoles() quedan bloqueadas igual, porque fallan cerrado.
@Injectable()
export class McpAccesoGuard implements CanActivate {
  constructor(
    @Inject('MCP_AUTH_ACTIVA') private readonly authActiva: boolean,
    private readonly moduleRef: ModuleRef,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.authActiva) return true;

    const jwt = this.moduleRef.get(McpAuthJwtGuard, { strict: false });
    await jwt.canActivate(context); // lanza 401 si no hay token válido

    const request = context.switchToHttp().getRequest<Request & { user?: UsuarioMcp }>();
    const usuario = request.user;
    if (usuario) {
      const equipo = this.config
        .get('EQUIPO_GITHUB', { infer: true })
        .split(',')
        .map((u) => u.trim().toLowerCase())
        .filter(Boolean);
      const esEquipo = equipo.includes(String(usuario.username ?? '').toLowerCase());
      usuario.roles = esEquipo ? [ROL_EQUIPO] : [];
    }
    return true;
  }
}

interface UsuarioMcp {
  username?: string;
  roles?: string[];
}
