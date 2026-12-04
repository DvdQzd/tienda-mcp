# 4.3 El loop

> Módulo 4 · Tool calling · 10 min · código: rama `modulo-04`

**Objetivo:** escribir `LlmService.conversar()`, que deja al modelo llamar herramientas hasta responder, con un tope de pasos.

## Antes de grabar
- Estado de partida: lo que quedó en 4.2.
- `.env` con `mock` basta (todavía no hay endpoint).
- Abierto: `src/llm/llm.service.ts`.

## En pantalla
1. Agregar a los imports de `'ai'`: `stepCountIs` y `type ToolSet`.
2. Las interfaces nuevas:
   ```ts
   export interface Conversacion {
     instrucciones?: string;
     pregunta: string;
     herramientas: ToolSet;
     maxPasos?: number; // límite de vueltas modelo → herramienta → modelo
   }
   export interface PasoHerramienta { herramienta: string; entrada: unknown; ok: boolean; }
   export interface RespuestaConHerramientas extends Respuesta { pasos: PasoHerramienta[]; }
   ```
   (El campo `completa` se agrega en 4.6.)
3. El método `conversar()`: el mismo `generateText` de `generar()`, más `tools: herramientas` y `stopWhen: stepCountIs(maxPasos)` (`maxPasos = 5` por defecto), con `timeout: 60_000` porque ahora son varias llamadas.
4. Armar los `pasos` recorriendo `resultado.steps`: de cada `paso.content` se toman las partes `tool-result` (ok) y `tool-error` (falló), con `toolName` e `input`. Una línea de log por herramienta: `tool consultar_stock ok`.
5. Devolver `texto: resultado.text`, `pasos` y `uso: resumirUso(resultado.totalUsage)`.
6. `npx tsc --noEmit` sin errores.

## Decir sí o sí
- `generateText` hace el loop por ti: si el modelo pide una herramienta que tiene `execute`, el AI SDK la ejecuta, agrega el resultado a los mensajes y vuelve a llamar al modelo.
- `stopWhen` decide cuándo parar. Sin él, `generateText` se detiene después del primer paso: ejecuta la herramienta, pero el modelo nunca ve el resultado.
- El uso de tokens se toma de `totalUsage`, que suma todas las vueltas. En AI SDK 7, `usage` devuelve lo mismo (y `totalUsage` quedó marcado como deprecado); el uso de un solo paso está en `resultado.steps[i].usage`.
- `pasos` es lo que el modelo hizo: qué herramienta, con qué entrada y si funcionó. Sirve para depurar y para mostrarlo al usuario.

## Cierre
- `npx tsc --noEmit` sin errores (el método existe, pero todavía nadie lo llama).
- "En la siguiente lección lo conectamos a un endpoint y le hacemos la pregunta que el asistente no podía contestar."

## A fondo

### Qué hace `generateText` cuando le pasas `tools`
Leí el loop en el código del AI SDK 7.0.186 (`generate-text.ts`). Simplificado, hace esto:

1. Llama al modelo con los mensajes acumulados y las herramientas. Si la llamada falla por un error reintentable, la repite hasta `maxRetries` veces (2 en `conversar()`). El reintento es por llamada al modelo, no por loop.
2. Parsea cada `tool-call`: busca la herramienta por nombre y valida la entrada con su schema Zod. Si el nombre no existe o la entrada no cumple, la llamada queda marcada como inválida (lo vemos en 4.5).
3. Ejecuta las llamadas válidas que tienen `execute`. Si el modelo pidió varias en el mismo paso, corren **en paralelo** (`Promise.all`); la opción `toolCallConcurrency` lo limita.
4. Guarda el paso (`StepResult`) con todo su contenido.
5. Decide si sigue. **No** sigue si: el modelo no pidió herramientas (respondió), alguna herramienta no tiene `execute`, hay una aprobación pendiente, el paso terminó por `length` o `content-filter`, o se cumplió alguna condición de `stopWhen`. Si no, arma los mensajes `assistant` + `tool` y vuelve al punto 1.

El orden importa: la condición se revisa **después** de ejecutar las herramientas del paso. Por eso `stepCountIs(5)` significa "como máximo 5 llamadas al modelo". Si el paso 5 pide una herramienta, se ejecuta, pero su resultado nunca llega al modelo. Eso es justo lo que detecta `completa` en 4.6.

### `stopWhen` y sus condiciones
El valor por defecto es `isStepCount(1)`: un solo paso. Por eso, sin `stopWhen`, el modelo pide la herramienta, se ejecuta y ahí termina, con `text` vacío.

Un detalle de versión: en AI SDK 7.0.186, `stepCountIs` es un alias deprecado de `isStepCount`. Funciona igual (el código del proyecto lo usa), pero el editor lo muestra tachado. Otras condiciones que trae la librería:
- `hasToolCall('ajustar_stock')`: para cuando el último paso llamó a esa herramienta.
- `isLoopFinished()`: nunca para por sí sola; el loop termina solo cuando el modelo responde. Peligrosa sin otro tope.
- Una función propia, que recibe `{ steps }` y devuelve `boolean`. Por ejemplo, un tope por presupuesto de tokens:

```ts
stopWhen: [
  stepCountIs(5),
  ({ steps }) => steps.reduce((t, s) => t + (s.usage.inputTokens ?? 0), 0) > 20_000,
],
```

Con un arreglo, el loop para apenas **una** condición se cumple.

### Qué trae el resultado
- `resultado.steps`: un `StepResult` por llamada al modelo. Cada uno tiene `content`, `finishReason`, `usage`, `toolCalls`, `toolResults` y más.
- `resultado.text` y `resultado.finishReason`: los del **último** paso (internamente leen `finalStep`).
- `resultado.totalUsage` (y `usage`): la suma de todos los pasos.
- `resultado.stoppedBy`: por qué terminó el loop (`'model'`, `'stop-condition'`, `'tool-without-execute'` o `'approval'`). El proyecto no lo usa, pero es otra forma de saber si cortó el límite.

`paso.content` es una lista de partes con `type`: `text`, `reasoning`, `tool-call`, `tool-result`, `tool-error`, entre otras. `conversar()` toma solo `tool-result` y `tool-error` porque son las que dicen cómo terminó cada llamada. Un `tool-call` solo dice qué pidió el modelo.

### Ejemplo: los pasos de una corrección
Con la pregunta del test de 4.8 ("¿stock?") y el modelo simulado, `resultado.steps` queda así:

1. Paso 0: `tool-call` a `consultar_stock` con `POL-NEGRA-M` y un `tool-error`. `finishReason: 'tool-calls'`.
2. Paso 1: `tool-call` con `POL-NEG-M` y un `tool-result` con el producto. `finishReason: 'tool-calls'`.
3. Paso 2: una parte `text` con "Quedan 3 poleras negras talla M.". `finishReason: 'stop'`.

Y `pasos` resume eso en dos entradas: la primera con `ok: false`, la segunda con `ok: true`. Tres llamadas al modelo, dos herramientas. Fíjate que `pasos` cuenta herramientas, no llamadas al modelo: un solo paso con dos llamadas en paralelo agrega dos entradas.

### `timeout` y `maxRetries` con varios pasos
`timeout: 60_000` como número es el tope **total** de toda la llamada: todos los pasos y todas las herramientas. Si se pasa, el AI SDK aborta con un `TimeoutError`, y `LlmErrorFilter` lo convierte en 504. El AI SDK también acepta un objeto con `totalMs`, `stepMs` y `toolMs` para topes por paso o por herramienta. El proyecto no los usa.

Ojo con la suma: cada llamada al modelo puede reintentarse 2 veces. En el peor caso, 5 pasos son 15 llamadas, todas dentro de los mismos 60 segundos.

### Por qué un método en `LlmService` y no `generateText` en el controlador
El comentario de `LlmService` lo dice: es la única puerta al modelo. Timeouts, reintentos, logs y uso quedan en un solo lugar. El controlador solo dice qué instrucciones, qué herramientas y cuántos pasos. Y `conversar()` no sabe nada de productos: recibe un `ToolSet` cualquiera.

El AI SDK trae también una clase `ToolLoopAgent` que encapsula este mismo loop. Aquí se usa `generateText` directo para ver cada pieza.

### Errores típicos
- **Respuesta vacía con `pasos` llenos.** Falta `stopWhen`: solo hubo un paso.
- **`uso` sospechosamente bajo.** Estás leyendo el uso de un paso (`steps.at(-1).usage`) y no el total.
- **Una herramienta pedida que no aparece en `pasos`.** Su paso terminó por `length` o `content-filter`: con esos motivos el AI SDK no ejecuta herramientas.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
- https://ai-sdk.dev/docs/agents/loop-control
