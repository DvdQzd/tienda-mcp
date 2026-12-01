# 2.7 Tests sin gastar tokens

> Módulo 2 · Una capa de LLM inyectable · 12 min · código: rama `modulo-02`

**Objetivo:** testear la app completa reemplazando solo el modelo, sin llamar a ninguna API.

## Antes de grabar
- Estado de partida: fin de la lección 2.6 (filtro de errores y loop de streaming).
- Sin Docker y sin la app corriendo: los tests levantan su propia instancia.
- `.env` válido: con `AI_PROVIDER=mock` o el de la 2.6. `test/asistente.spec.ts` importa `AppModule`, que lee y valida el `.env`; si la config es inválida, esos tests no arrancan.
- Archivos abiertos: `package.json`.

## En pantalla
1. Terminal: `npm install -D vitest unplugin-swc @swc/core @nestjs/testing supertest @types/supertest`
2. En `package.json`, los scripts `"test": "vitest run"` y `"test:watch": "vitest"`.
3. Crear `vitest.config.mts`:

```typescript
// SWC compila los decoradores con su metadata, que Nest necesita para la inyección.
export default defineConfig({
  test: {
    include: ['test/**/*.spec.ts'],
    environment: 'node',
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
```

4. `test/llm.service.spec.ts` (2 tests): `new LlmService(modeloFijo('¡Hola!'))`, sin Nest. Un test revisa el texto y el uso; el otro usa `modelo.doGenerateCalls` para comprobar que las instrucciones llegan como mensaje `system`.
5. `test/asistente.spec.ts` (7 tests), la función clave:

```typescript
// Levanta la app completa reemplazando solo el modelo. Ningún test llama a una API real.
async function crearApp(modelo: MockLanguageModelV4): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(LLM_MODEL)
    .useValue(modelo)
    .compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}
```

   Recorrer los casos: `preguntar` responde con el eco, la pregunta vacía da 400, el stream entrega el texto completo, una key inválida da 502 y, en streaming, un error antes del primer texto también da 502. Los dos últimos usan un `MockLanguageModelV4` que lanza un `APICallError` con `statusCode: 401`. Dos más: un modelo que lanza `new DOMException('The operation timed out.', 'TimeoutError')` da 504 con «tardó demasiado», y `stock-bajo` con `umbral=abc` o `-1` da 400.
6. `test/env.spec.ts` (4 tests): de paso, dejamos testeada la validación del `.env` del módulo 1 (`validarEnv`).
7. Terminal: `npm test`.

## Decir sí o sí
- Se levanta la app completa y se reemplaza solo `LLM_MODEL` con `overrideProvider`. Por eso valió la pena el token de inyección de la 2.2.
- Los errores del proveedor se simulan con un mock que lanza `APICallError`: probamos el 502 sin red y sin key.
- `doGenerateCalls` guarda lo que le llegó al modelo: así se testea lo que le mandamos, no solo lo que responde.
- SWC es necesario porque Nest depende de la metadata de los decoradores para inyectar dependencias, y el compilador que Vitest usa por defecto (esbuild) no la genera.
- Estos tests son rápidos, gratis y siempre dan lo mismo: se pueden correr en cada cambio.

## Cierre
- `npm test`: 3 archivos y 13 tests en verde (2 de `LlmService`, 7 del asistente y de la API, 4 de `validarEnv`).
- "Todo funciona sin gastar un peso. En la última lección del módulo lo conectamos a un modelo de verdad."
