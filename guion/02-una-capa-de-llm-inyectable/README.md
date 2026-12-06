# Módulo 2 · Una capa de LLM inyectable

Al terminar, la app habla con cualquier proveedor detrás de un solo service, responde completo o en streaming, traduce los errores del proveedor y tiene tests que no gastan tokens. Código final: rama `modulo-02`, con 13 tests pasando. Duración total: unos 74 minutos.

Prerrequisitos de conocimiento: módulos, providers y controladores de Nest a nivel básico, `async`/`await` y promesas, y lo visto en el módulo 1 (`ConfigService` y la validación del `.env` con Zod).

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

Modificados: `src/app.module.ts` (importa `LlmModule` y `AsistenteModule`), `src/productos/productos.controller.ts` (`umbral` validado con Zod: un `abc` responde 400 y un `umbral=` vacío usa el 5 por defecto) y `package.json` (AI SDK, vitest y los scripts de test).

## Conceptos del módulo

- **LanguageModel (2.1, 2.2):** el contrato del AI SDK 7 para un modelo: un objeto V4 con `doGenerate` y `doStream`. Los proveedores y el mock lo cumplen igual.
- **Partes de stream (2.1, 2.5):** `stream-start`, `text-start`, `text-delta`, `text-end`, `finish`. El proveedor las emite con `delta`; `streamText` las entrega con `text` y suma `start`, `start-step`, `finish-step`.
- **MockLanguageModelV4 y simulateReadableStream (2.1, 2.7):** un modelo falso de `ai/test` que registra lo que recibe (`doGenerateCalls`) y un stream con pausas entre chunks.
- **Token de inyección (2.2, 2.7):** `LLM_MODEL` es un `Symbol`. Hace falta porque `LanguageModel` es un tipo y no existe en runtime. Es el punto que los tests reemplazan.
- **Factory provider (2.2):** `useFactory` con `inject: [ConfigService]`. Corre una vez al arrancar y elige el proveedor según `AI_PROVIDER`.
- **Módulo global y exports (2.3):** `@Global()` hace visible `LlmService` en toda la app; el modelo queda privado de `LlmModule`.
- **generateText (2.3):** normaliza el prompt (`instructions` pasa a mensaje `system`), llama a `doGenerate` con reintentos y timeout, y aplana el uso de tokens.
- **Reintentos (2.3, 2.6):** hasta `maxRetries` + 1 intentos, solo para 408, 409, 429, 5xx y cortes de red, con esperas de 2 y 4 segundos o lo que diga `retry-after`. Al agotarse: `RetryError`.
- **Timeout y AbortSignal (2.3, 2.5, 2.6):** `timeout` crea `AbortSignal.timeout`; al vencer llega una `DOMException` `TimeoutError` (o una parte `abort` en streaming). Un `AbortController` atado a `res.on('close')` corta el `fetch` al proveedor.
- **Pipes y validación con Zod (2.4):** `ZodValidationPipe` valida body y query con `safeParse` y responde 400 con un mensaje por problema.
- **Streaming HTTP (2.5):** `streamText` sin `await`, `@Res()` para escribir la respuesta a mano y `Transfer-Encoding: chunked` hacia el cliente; SSE desde el proveedor.
- **Exception filter (2.6):** `@Catch(AISDKError, DOMException)` traduce errores del proveedor con una sola función, `traducirError`: 401/403 y 400/404 a 502, 429 a 429, timeout y 504 del proveedor a 504, el resto a 502.
- **Status antes del primer byte (2.6):** en streaming, el status se fija con el primer texto; si el error llega antes, todavía se puede responder el código correcto. Si llega después, va como última línea: `[error 429] ...`.
- **Tests con la app completa (2.7):** `Test.createTestingModule` + `overrideProvider(LLM_MODEL)` + supertest. SWC compila los tests para que exista la metadata de decoradores.
- **Proveedor por configuración (2.8):** cambiar `AI_PROVIDER`, `AI_MODEL` y la key, y reiniciar. Ningún archivo de `src/` cambia.
