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

## Conceptos del módulo

Prerrequisitos: TypeScript, NestJS básico (módulos, controladores, services, inyección de dependencias), HTTP y JSON, y git con ramas. No hace falta saber nada de IA.

- **Modelo vs código normal (1.2)**: un LLM predice texto con probabilidades, cuesta por token, tarda segundos y puede equivocarse. Lo que tiene una sola respuesta correcta va en código.
- **El modelo decide, el código garantiza (1.2)**: el modelo propone filtros o llamadas a herramientas; schemas de Zod y services validan y ejecutan.
- **Tres puertas, mismos services (1.3, 1.4)**: REST, asistente y MCP llaman a `ProductosService`; la lógica no se duplica.
- **Dónde vive el modelo (1.1, 1.3)**: en el asistente lo llama tu servidor con tu API key; en MCP lo pone el cliente (Claude) y tu servidor solo ejecuta tools.
- **Capa de LLM (1.3)**: solo `src/llm/` conoce al proveedor; se elige con `AI_PROVIDER` (módulo 2).
- **MCP (1.3, 1.4)**: protocolo abierto con roles host, cliente y servidor, y mensajes JSON-RPC 2.0. Un servidor expone tools, resources y prompts.
- **Tools MCP (1.4)**: nombre, descripción, `inputSchema` en JSON Schema (generado desde Zod) y `annotations` como `readOnlyHint`, que son pistas y no permisos. Se descubren con `tools/list` y se ejecutan con `tools/call`.
- **Errores de una tool (1.4)**: error de protocolo (JSON-RPC, por ejemplo `-32602`) vs error de ejecución (`isError: true`), que el modelo puede usar para corregirse.
- **Streamable HTTP stateless (1.4)**: un solo endpoint `POST /mcp`, un servidor MCP nuevo por pedido, respuesta en JSON.
- **App híbrida de Nest (1.4)**: `connectMicroservice` + `startAllMicroservices()` antes de `listen`, para REST y MCP en el mismo puerto.
- **`@McpController` y `@Tool` (1.4)**: un controlador de Nest con handlers de mensajes; los argumentos llegan validados por Zod con `@Payload()`.
- **Configuración validada (1.5)**: `ConfigModule.forRoot({ validate: validarEnv })` valida el entorno al arrancar y la app no levanta si falta algo.
- **Zod para el entorno (1.5)**: `z.coerce.number()`, `default`, `z.enum`, `superRefine` para reglas entre campos y `safeParse` para armar el mensaje.
- **`ConfigService<Env, true>` (1.5)**: variables tipadas con `infer: true`, en vez de leer `process.env` suelto.
