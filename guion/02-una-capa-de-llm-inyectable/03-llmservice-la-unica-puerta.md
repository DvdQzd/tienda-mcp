# 2.3 LlmService, la única puerta

> Módulo 2 · Una capa de LLM inyectable · 8 min · código: rama `modulo-02`

**Objetivo:** encapsular `generateText` en `LlmService`, con reintentos, timeout y uso de tokens, para que el resto de la app nunca importe el AI SDK.

## Antes de grabar
- Estado de partida: fin de la lección 2.2 (`LlmModule` con el provider `LLM_MODEL`, importado en `AppModule`).
- Sin Docker. `.env` con `AI_PROVIDER=mock` (o sin `.env`).
- Archivo abierto: `src/llm/llm.module.ts`.

## En pantalla
1. Crear `src/llm/llm.service.ts` con las interfaces `Consulta` (`instrucciones?`, `pregunta`) y `Respuesta` (`texto`, `uso`).
2. Escribir `LlmService` con `generar()`:

```typescript
@Injectable()
export class LlmService {
  constructor(@Inject(LLM_MODEL) private readonly modelo: LanguageModel) {}

  async generar({ instrucciones, pregunta }: Consulta): Promise<Respuesta> {
    const resultado = await generateText({
      model: this.modelo,
      instructions: instrucciones,
      prompt: pregunta,
      maxRetries: 2,
      timeout: 30_000,
    });
    return { texto: resultado.text, uso: resumirUso(resultado.usage) };
  }
}

function resumirUso(uso: LanguageModelUsage) {
  return { entrada: uso.inputTokens, salida: uso.outputTokens };
}
```

3. Volver a `llm.module.ts`: agregar `@Global()`, sumar `LlmService` a `providers` y `exports: [LlmService]`.

```typescript
@Global()
@Module({
  providers: [
    { provide: LLM_MODEL, inject: [ConfigService], useFactory: crearModelo },
    LlmService,
  ],
  exports: [LlmService],
})
export class LlmModule {}
```

4. Terminal: `npm run start:dev`. Levanta sin errores de inyección.

## Decir sí o sí
- El resto de la app nunca importa el AI SDK, solo `LlmService`. Timeouts, logs y costos se manejan en un solo lugar: en el módulo 6 se agrega aquí el control de gasto y en el módulo 8 las trazas, sin tocar los controladores.
- En el AI SDK 7 el system prompt se pasa como `instructions` (`system` quedó obsoleto).
- `maxRetries: 2` es el valor por defecto, pero lo dejamos explícito: son hasta 3 intentos, y solo se reintentan los errores que vale la pena reintentar, como un 429, un 5xx o un corte de red. Una key inválida (401) no se reintenta.
- `timeout: 30_000` corta la llamada si el proveedor tarda más de 30 segundos.
- `uso` traduce los nombres del SDK (`inputTokens`, `outputTokens`) a los nuestros (`entrada`, `salida`): la API no expone la forma interna del SDK.
- `@Global()` permite inyectar `LlmService` en cualquier módulo sin importar `LlmModule`. Se exporta el service, no el modelo.

## Cierre
- `npm run start:dev` levanta sin errores.
- "El service está listo, pero nadie lo llama. En la próxima lección creamos el primer endpoint del asistente."
