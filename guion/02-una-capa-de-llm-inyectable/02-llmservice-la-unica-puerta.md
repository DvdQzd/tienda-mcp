# 2.2 LlmService, la única puerta

> Módulo 2 · Una capa de LLM inyectable · 10 min · código: rama `modulo-02`

- **En pantalla:** `llm.service.ts` con `generar()`.
- **Decir sí o sí:** el resto de la app nunca importa el AI SDK; los timeouts, logs y costos se manejan en un solo lugar. En el AI SDK 7 el system prompt se pasa como `instructions` (`system` quedó obsoleto). `maxRetries: 2` reintenta solo los errores que vale la pena reintentar, como un 429 o un 5xx.
