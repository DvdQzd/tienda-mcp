# Módulo 2 · Una capa de LLM inyectable

Al terminar, la app habla con cualquier proveedor detrás de un solo service, responde completo o en streaming, traduce los errores del proveedor y tiene tests que no gastan tokens. Código final: rama `modulo-02`, con 13 tests pasando. Duración total: unos 74 minutos.

Punto de partida: rama `modulo-01`. No hace falta Docker: en este módulo no hay Postgres ni Redis. Hasta la lección 2.5 basta el modelo `mock`; la 2.6 usa una key falsa y la 2.8 una key real.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [2.1 Un modelo de mentira](01-un-modelo-de-mentira.md) | 10 min | Trabajar y testear sin API key con `ai/test` |
| [2.2 El proveedor se elige en el .env](02-el-proveedor-se-elige-en-el-env.md) | 8 min | Crear el modelo según `AI_PROVIDER` y dejarlo inyectable con `LLM_MODEL` |
| [2.3 LlmService, la única puerta](03-llmservice-la-unica-puerta.md) | 8 min | Encapsular `generateText` con reintentos, timeout y uso de tokens |
| [2.4 El primer endpoint](04-el-primer-endpoint.md) | 10 min | `/asistente/preguntar` con body validado por Zod |
| [2.5 Streaming](05-streaming.md) | 8 min | Enviar la respuesta por partes y cortar si el cliente se va |
| [2.6 Cuando el proveedor falla](06-cuando-el-proveedor-falla.md) | 12 min | Responder 502, 429 o 504 claros, también en streaming |
| [2.7 Tests sin gastar tokens](07-tests-sin-gastar-tokens.md) | 12 min | Testear la app completa reemplazando solo el modelo |
| [2.8 Ahora con un modelo real](08-ahora-con-un-modelo-real.md) | 6 min | Cambiar a Claude, OpenAI o Gemini sin tocar código |

## Cómo queda armado

Solo `LlmService` usa el AI SDK. El modelo llega por el token `LLM_MODEL`, que `crearModelo` resuelve según el `.env`; en los tests se reemplaza ese token y nada más.

```mermaid
flowchart LR
  cliente[curl / cliente] -->|POST /asistente/preguntar<br>POST /asistente/stream| ctrl[AsistenteController<br>ZodValidationPipe]
  ctrl --> svc[LlmService<br>generar / transmitir]
  ctrl -. errores del SDK .-> filtro[LlmErrorFilter<br>502 / 429 / 504]
  svc -->|inyecta LLM_MODEL| fabrica{crearModelo<br>según AI_PROVIDER}
  fabrica --> anthropic[Anthropic]
  fabrica --> openai[OpenAI]
  fabrica --> google[Google]
  fabrica --> mock[modelo mock<br>ai/test]
  tests[tests<br>overrideProvider] -. reemplaza LLM_MODEL .-> svc
```

## Archivos nuevos del módulo

- `src/llm/modelo-mock.ts`, `llm.constants.ts`, `llm.module.ts`, `llm.service.ts`, `llm-error.filter.ts`
- `src/common/zod-validation.pipe.ts`
- `src/asistente/asistente.controller.ts`, `asistente.module.ts`
- `vitest.config.mts` y `test/` (`llm.service.spec.ts`, `asistente.spec.ts`, `env.spec.ts`)

Modificados: `src/app.module.ts` (importa `LlmModule` y `AsistenteModule`), `src/productos/productos.controller.ts` (`umbral` validado con Zod: un `abc` responde 400) y `package.json` (AI SDK, vitest y los scripts de test).
