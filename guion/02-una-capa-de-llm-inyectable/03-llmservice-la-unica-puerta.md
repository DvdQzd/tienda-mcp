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

## A fondo

### Qué hace generateText paso a paso
Con `generar({ instrucciones: INSTRUCCIONES, pregunta: '¿Tienen polerones grises?' })`, el AI SDK 7.0.186 hace esto:

1. Resuelve el modelo: como `this.modelo` es un objeto V4, lo usa tal cual.
2. Normaliza el prompt: `instructions` se vuelve un mensaje `system` y `prompt` un mensaje `user` con una parte de texto. Es el arreglo que viste en la 2.1.
3. Prepara los reintentos (`maxRetries`) y la señal de corte: junta tu `abortSignal` (aquí no hay) con `AbortSignal.timeout(30_000)`.
4. Llama a `modelo.doGenerate(...)` dentro de la función de reintentos.
5. Convierte la respuesta: arma `text`, aplana `usage`, guarda `finishReason`, `response` y los pasos (`steps`).

Sin herramientas hay un solo paso. El valor por defecto de `stopWhen` es `isStepCount(1)`.

Con Anthropic, el paso 4 termina en un `POST https://api.anthropic.com/v1/messages`. Las instrucciones viajan en el campo `system` del body y la pregunta en `messages`. La respuesta es un JSON con el texto y el uso, que el provider traduce al formato de la 2.1.

### instructions y system
En la versión instalada, el tipo `Prompt` tiene `instructions?: Instructions` y `system?: Instructions` marcado `@deprecated Use instructions instead`. `Instructions` puede ser un string, un `SystemModelMessage` o un arreglo de ellos. La forma de objeto sirve para pasar opciones del proveedor junto al system prompt, por ejemplo el caché de prompts de Anthropic.

### Cómo funcionan los reintentos
Lo saqué del código de `ai` y `@ai-sdk/provider-utils`:

- `maxRetries: 2` significa hasta 3 intentos en total. El valor por defecto también es 2.
- Solo se reintenta un `APICallError` con `isRetryable === true`. Al crearse, ese campo vale `true` por defecto si el status es 408, 409, 429 o 500 o más. Los cortes de red (`ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, `fetch failed`, etc.) se convierten en un `APICallError` reintentable.
- La espera crece: 2 segundos antes del segundo intento y 4 antes del tercero (factor 2).
- Si el proveedor manda `retry-after-ms` o `retry-after`, el SDK usa ese valor en vez del suyo, siempre que esté entre 0 y 60 segundos.
- Un error de corte (`AbortError` o `TimeoutError`) nunca se reintenta: se relanza al tiro.

Qué sale al final depende del caso:

| Caso | Qué lanza `generateText` |
| --- | --- |
| Primer intento con error no reintentable (401) | el `APICallError` tal cual |
| Se agotan los 3 intentos (429, 429, 429) | `RetryError` con `reason: 'maxRetriesExceeded'` |
| Reintentó y después vino uno no reintentable | `RetryError` con `reason: 'errorNotRetryable'` |
| Timeout | la `DOMException` `TimeoutError` |

`RetryError` trae `errors` (todos los intentos) y `lastError`. Su mensaje se ve así: `Failed after 3 attempts. Last error: ...`. El filtro de la 2.6 se apoya en esta tabla.

### Cómo funciona el timeout
`timeout: 30_000` es un número, y el SDK lo trata como tiempo total. Crea `AbortSignal.timeout(30000)` y le pasa la señal al provider, que la entrega a `fetch`. A los 30 segundos la señal se dispara y `fetch` rechaza con su motivo: una `DOMException` con `name: 'TimeoutError'` y el mensaje `The operation was aborted due to timeout`. Lo comprobé en Node 22.

Detalle importante: los 30 segundos cubren todo, incluidas las esperas entre reintentos. Con dos esperas de 2 y 4 segundos quedan 24 segundos para los intentos mismos.

`timeout` también acepta un objeto: `totalMs`, `stepMs`, `firstChunkMs`, `chunkMs`, `toolMs` y `tools`. `firstChunkMs` y `chunkMs` solo aplican al streaming. No los usamos.

### Por qué una sola puerta
`LlmService` es el único archivo que importa `generateText` y `streamText`. Así, lo que cruza todas las llamadas vive en un lugar: reintentos, timeouts, el registro de uso, y más adelante el control de gasto (módulo 6) y las trazas (módulo 8). La alternativa, llamar al SDK desde cada controlador, repite esas decisiones y deja que cada uno las tome distinto.

`Respuesta` usa nombres propios (`texto`, `uso.entrada`, `uso.salida`). Si mañana el SDK renombra `inputTokens`, se cambia `resumirUso` y nada más.

### @Global() y exports
`@Global()` registra los `exports` de `LlmModule` en todos los módulos sin que tengan que importarlo. La documentación de Nest recomienda usarlo poco: aquí se justifica porque `LlmService` es infraestructura que van a usar muchos módulos del curso.

`exports: [LlmService]` publica solo el service. `LLM_MODEL` queda privado del módulo: `LlmService` lo puede inyectar porque vive en el mismo módulo, pero un controlador no. Eso hace cumplir la regla de la única puerta.

### Errores típicos
- `Nest can't resolve dependencies of the LlmService (?)`: falta el provider `LLM_MODEL` en `LlmModule` o el `@Inject(LLM_MODEL)`.
- Inyectar `LlmService` en otro módulo y que no lo encuentre: falta `@Global()` o falta `LlmService` en `exports`.
- Respuestas que tardan unos 6 segundos y después fallan: son los reintentos (2 s + 4 s) contra un proveedor que responde 429 o 5xx. En el log, el mensaje empieza con `Failed after 3 attempts`.
- `uso.entrada` en `undefined`: algunos proveedores no informan tokens en todos los casos. El tipo del SDK lo permite (`number | undefined`).

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/settings
- https://ai-sdk.dev/docs/ai-sdk-core/generating-text
- https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static
