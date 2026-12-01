# Módulo 2 · Una capa de LLM inyectable

Al terminar, la app habla con cualquier proveedor detrás de un solo service, responde completo o en streaming, traduce los errores del proveedor y tiene tests que no gastan tokens. Código final: rama `modulo-02`, con 11 tests pasando. Duración total: unos 75 minutos.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [2.1 El proveedor se elige en el .env](01-el-proveedor-se-elige-en-el-env.md) | 10 min | Instalar el AI SDK y crear el modelo según `AI_PROVIDER` |
| [2.2 LlmService, la única puerta](02-llmservice-la-unica-puerta.md) | 10 min | Encapsular `generateText` con reintentos, timeout y uso de tokens |
| [2.3 Un modelo de mentira](03-un-modelo-de-mentira.md) | 8 min | Trabajar y testear sin API key con `ai/test` |
| [2.4 El primer endpoint](04-el-primer-endpoint.md) | 8 min | `/asistente/preguntar` con body validado por Zod |
| [2.5 Streaming](05-streaming.md) | 12 min | Enviar la respuesta por partes y cortar si el cliente se va |
| [2.6 Cuando el proveedor falla](06-cuando-el-proveedor-falla.md) | 10 min | Responder 502 o 429 claros, también en streaming |
| [2.7 Tests sin gastar tokens](07-tests-sin-gastar-tokens.md) | 10 min | Testear la app completa reemplazando solo el modelo |
| [2.8 Ahora con un modelo real](08-ahora-con-un-modelo-real.md) | 5 min | Cambiar a Claude, OpenAI o Gemini sin tocar código |
