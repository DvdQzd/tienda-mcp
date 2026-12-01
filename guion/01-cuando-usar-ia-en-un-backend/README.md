# Módulo 1 · Cuándo usar IA en un backend

Al terminar, el alumno sabe dónde aporta la IA en su backend, conoce la arquitectura del curso y tiene el proyecto corriendo con la configuración validada. Código final: rama `modulo-01` (sin tests todavía: llegan en el módulo 2). Duración total: unos 45 minutos.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [1.1 Qué vamos a construir](01-que-vamos-a-construir.md) | 5 min | Ver el asistente terminado y saber qué se aprende en cada módulo |
| [1.2 Cuándo sí y cuándo no](02-cuando-si-y-cuando-no.md) | 10 min | Distinguir las tareas que piden un modelo de las que piden código normal |
| [1.3 La arquitectura del curso](03-la-arquitectura-del-curso.md) | 8 min | Entender cómo encajan REST, la capa de LLM, el asistente y MCP |
| [1.4 Recorrido por el proyecto](04-recorrido-por-el-proyecto.md) | 10 min | Ubicarse en el código, dejarlo corriendo y entender por qué el service se comparte |
| [1.5 Configuración que no se rompe](05-configuracion-que-no-se-rompe.md) | 10 min | Validar las variables de entorno al arrancar con Zod |

Lo nuevo respecto de `inicio` (`git diff inicio..modulo-01`): `ProductosModule`, el servidor MCP del video gratuito (`productos.mcp.ts`, `McpStrategy` en `app.module.ts` y `main.ts`), la configuración validada (`src/config/env.ts`, `.env.example`), `normalizar` en `productos.service.ts` con `\p{M}` y las dependencias que usa el resto del curso.

## Diagrama: cómo queda el proyecto en `modulo-01`

```mermaid
flowchart LR
  curl["curl o navegador"] -->|"GET /productos"| rest["ProductosController<br/>REST"]
  inspector["MCP Inspector<br/>o Claude Code"] -->|"POST /mcp"| mcp["ProductosMcp<br/>3 tools de solo lectura"]

  subgraph productos["ProductosModule"]
    rest
    mcp
    service["ProductosService<br/>7 productos en memoria"]
  end

  rest --> service
  mcp --> service

  env[".env y variables de la terminal"] --> config["ConfigModule.forRoot<br/>validate: validarEnv"]
  config -->|"ConfigService tipado"| main["main.ts<br/>PORT, AI_PROVIDER"]
  config -.->|"si falta algo"| error["Configuración inválida:<br/>la app no levanta"]
```
