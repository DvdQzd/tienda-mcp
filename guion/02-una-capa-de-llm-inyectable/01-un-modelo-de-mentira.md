# 2.1 Un modelo de mentira

> Módulo 2 · Una capa de LLM inyectable · 10 min · código: rama `modulo-02`

**Objetivo:** tener un modelo de prueba que responde sin API key, para trabajar todo el módulo (y testear) sin gastar tokens.

## Antes de grabar
- Estado de partida: rama `modulo-01` con `npm install` hecho.
- Sin Docker: este módulo no usa Postgres ni Redis.
- `.env`: sin `.env`, o con `AI_PROVIDER=mock`.
- Archivos abiertos: `package.json` y `src/config/env.ts`.

## En pantalla
1. `package.json`: `ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai` y `@ai-sdk/google` ya vienen desde el módulo 1. En `src/config/env.ts`, `AI_PROVIDER` tiene `.default('mock')`: el mock existe en la config, pero todavía no en el código.
2. Terminal: `npm install @ai-sdk/provider` (solo lo usamos para los tipos del mock).
3. Crear `src/llm/modelo-mock.ts` con `crearModeloMock()`:

```typescript
export function crearModeloMock(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: 'eco',
    doGenerate: async (opciones) => {
      const texto = responder(opciones);
      return {
        content: [{ type: 'text', text: texto }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: uso(opciones, texto),
        warnings: [],
      };
    },
    doStream: async (opciones) => { /* paso 5 */ },
  });
}
```

4. Escribir `responder()`: toma el último mensaje del usuario y arma el eco `[mock] Recibí tu pregunta: «…». Configura AI_PROVIDER para usar un modelo real.`
5. Completar `doStream` con `simulateReadableStream` (`chunkDelayInMs: 30`) y recorrer las partes: `stream-start`, `text-start`, un `text-delta` por palabra, `text-end` y `finish` con el uso.
6. Escribir `uso()`: cuenta palabras como si fueran tokens, solo para que el uso no llegue vacío.
7. Terminal: `npx tsc --noEmit`.

## Decir sí o sí
- Para el AI SDK, un modelo es un objeto con dos métodos: `doGenerate` (respuesta completa) y `doStream` (por partes). Los proveedores reales los implementan llamando a su API; el mock los implementa con un eco.
- `MockLanguageModelV4` y `simulateReadableStream` vienen en `ai/test`: son parte del AI SDK, no una librería aparte.
- El mock responde un eco de la pregunta, así que se nota de inmediato que no es un modelo real.
- El streaming simulado manda una palabra cada 30 ms: en la lección 2.5 se va a ver llegar el texto por partes.
- El conteo de tokens es aproximado (palabras, no tokens reales).
- Con esto se puede seguir el curso sin API key, y los tests de la lección 2.7 no gastan tokens.

## Cierre
- `npx tsc --noEmit` termina sin errores.
- "Todavía nadie usa este modelo. En la próxima lección hacemos que el `.env` decida entre el mock y un proveedor real."
