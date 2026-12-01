# 2.1 El proveedor se elige en el .env

> Módulo 2 · Una capa de LLM inyectable · 10 min · código: rama `modulo-02`

- **En pantalla:** `npm install ai @ai-sdk/anthropic @ai-sdk/openai @ai-sdk/google` @ai-sdk/provider y la función `crearModelo` en `llm.module.ts`.
- **Decir sí o sí:** `LLM_MODEL` es un token de inyección; quien lo usa no sabe qué proveedor hay detrás. La API key se pasa desde `ConfigService`, no se lee suelta de `process.env`.

```typescript
export function crearModelo(config: ConfigService<Env, true>): LanguageModel {
  const modelo = config.get('AI_MODEL', { infer: true }) as string;
  switch (config.get('AI_PROVIDER', { infer: true })) {
    case 'anthropic':
      return createAnthropic({ apiKey: config.get('ANTHROPIC_API_KEY', { infer: true }) })(modelo);
    // openai y google, igual
    case 'mock':
      return crearModeloMock();
  }
}
```
