# 2.2 El proveedor se elige en el .env

> Módulo 2 · Una capa de LLM inyectable · 8 min · código: rama `modulo-02`

**Objetivo:** crear el modelo según `AI_PROVIDER` y dejarlo inyectable con el token `LLM_MODEL`.

## Antes de grabar
- Estado de partida: fin de la lección 2.1 (`src/llm/modelo-mock.ts` creado).
- Sin Docker. `.env` sin proveedor real (`AI_PROVIDER=mock` o sin `.env`).
- Archivos abiertos: `src/config/env.ts` y `src/app.module.ts`.

## En pantalla
1. Crear `src/llm/llm.constants.ts`:

```typescript
// Token de inyección del modelo. Quien lo inyecta no sabe qué proveedor hay detrás.
export const LLM_MODEL = Symbol('LLM_MODEL');
```

2. Crear `src/llm/llm.module.ts` con la función `crearModelo`:

```typescript
export function crearModelo(config: ConfigService<Env, true>): LanguageModel {
  const proveedor = config.get('AI_PROVIDER', { infer: true });
  const modelo = config.get('AI_MODEL', { infer: true }) as string;

  switch (proveedor) {
    case 'anthropic':
      return createAnthropic({ apiKey: config.get('ANTHROPIC_API_KEY', { infer: true }) })(modelo);
    case 'openai':
      return createOpenAI({ apiKey: config.get('OPENAI_API_KEY', { infer: true }) })(modelo);
    case 'google':
      return createGoogleGenerativeAI({
        apiKey: config.get('GOOGLE_GENERATIVE_AI_API_KEY', { infer: true }),
      })(modelo);
    case 'mock':
      return crearModeloMock();
  }
}
```

3. En el mismo archivo, el módulo con un solo provider (en la 2.3 le sumamos `LlmService`):

```typescript
@Module({
  providers: [{ provide: LLM_MODEL, inject: [ConfigService], useFactory: crearModelo }],
})
export class LlmModule {}
```

4. Agregar `LlmModule` a los `imports` de `src/app.module.ts`, después de `ConfigModule.forRoot(...)`.
5. Terminal: `npm run start:dev`. En la consola: `IA:       mock`.
6. Cortar y levantar con datos de mentira: `AI_PROVIDER=anthropic AI_MODEL=claude-haiku-5-5 ANTHROPIC_API_KEY=sk-falsa npm run start:dev`. Levanta igual y muestra `IA:       anthropic`.

## Decir sí o sí
- `LLM_MODEL` es un token de inyección: quien lo usa recibe un `LanguageModel` y no sabe qué proveedor hay detrás.
- La API key se pasa desde `ConfigService`, que ya está validado por `env.ts`. No se lee suelta de `process.env`.
- El `as string` es seguro: con un proveedor real, `env.ts` no deja arrancar la app si falta `AI_MODEL` (lo vimos en la 1.5).
- El `switch` cubre todos los valores de `AI_PROVIDER`: si mañana se agrega un proveedor al enum y se olvida su `case`, TypeScript no compila.
- Crear el modelo no llama a la API. Por eso la app levanta con una key falsa: la key se prueba recién en la primera pregunta (lo vemos en la 2.6).

## Cierre
- `npm run start:dev` levanta sin errores y muestra el proveedor elegido.
- "Ya tenemos el modelo inyectable, pero nadie debería usarlo directo. En la próxima lección le ponemos una sola puerta: `LlmService`."
