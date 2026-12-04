# 3.5 Cuando el modelo no cumple

> Módulo 3 · Salida estructurada · 12 min · código: rama `modulo-03`

**Objetivo:** que una respuesta que no cumple el schema no termine en error: pedirle al modelo que corrija una vez y, si sigue sin cumplir, responder 200 con un plan B.

## Antes de grabar
- Estado de partida: el código como quedó al final de 3.4.
- Sin Docker. `.env` con `AI_PROVIDER=mock` (toda la demo de esta lección funciona sin API key).
- `npm run start:dev` corriendo, con la terminal del servidor visible (ahí salen los logs).
- Archivos abiertos: `src/llm/llm.service.ts` y `src/asistente/asistente.controller.ts`.

## En pantalla
1. Forzar una respuesta inválida con el mock: «0 lucas» se convierte en `precioMaxClp: 0`, y el schema pide un número positivo.
   ```bash
   curl -X POST localhost:3000/asistente/buscar -H 'content-type: application/json' \
     -d '{"pregunta":"polerón de 0 lucas"}'
   ```
   Resultado: `502` con «El proveedor de IA no respondió correctamente.». Explicar: el AI SDK lanzó `NoObjectGeneratedError`, que es un `AISDKError`, y el filtro del módulo 2 lo trató como si el proveedor estuviera caído. No lo está: respondió, pero mal.
2. `src/llm/llm.service.ts`: sumar `Logger` al import de `@nestjs/common` y `NoObjectGeneratedError` y `type ModelMessage` al de `'ai'`. Agregar `reintentos` a la interfaz:
   ```typescript
   reintentos?: number; // cuántas veces le pedimos al modelo que corrija su respuesta
   ```
3. Antes de `LlmService`, el error propio:
   ```typescript
   // El modelo respondió, pero ni corrigiendo cumplió el formato.
   // Quien llama decide el plan B (no es un error del proveedor).
   export class ExtraccionFallidaError extends Error {
     override name = 'ExtraccionFallidaError';
     constructor(
       message: string,
       readonly respuestaDelModelo?: string,
     ) {
       super(message);
     }
   }
   ```
4. En la clase, `private readonly logger = new Logger(LlmService.name);` y la versión final de `extraer()`:
   ```typescript
   // Convierte texto libre en un objeto que cumple el schema, o falla con ExtraccionFallidaError.
   async extraer<S extends z.ZodType>({
     schema,
     instrucciones,
     texto,
     reintentos = 1,
   }: Extraccion<S>): Promise<z.infer<S>> {
     const mensajes: ModelMessage[] = [{ role: 'user', content: texto }];

     for (let intento = 0; ; intento++) {
       try {
         const resultado = await generateText({
           model: this.modelo,
           instructions: instrucciones,
           messages: mensajes,
           output: Output.object({ schema }),
           // OpenAI usa por defecto un modo estricto que exige que todos los campos sean
           // obligatorios, y nuestros filtros son opcionales. Sin modo estricto, si el modelo
           // no cumple el schema, lo corrige el reintento de abajo (igual que con los demás).
           providerOptions: { openai: { strictJsonSchema: false } },
           maxRetries: 2,
           timeout: 30_000,
         });
         return resultado.output as z.infer<S>;
       } catch (error) {
         // Errores de red o de API key no se corrigen pidiéndole otra cosa al modelo.
         if (!NoObjectGeneratedError.isInstance(error)) throw error;

         const causa = error.cause instanceof Error ? error.cause.message : error.message;
         const motivo = causa.slice(0, 500); // acotado: va al log y de vuelta al modelo
         this.logger.warn(`Salida inválida (intento ${intento + 1}): ${motivo}`);
         if (intento >= reintentos) {
           throw new ExtraccionFallidaError(motivo, error.text);
         }
         // Le mostramos su respuesta y el error, y le pedimos que corrija.
         // Un mensaje del asistente vacío no es válido en todos los proveedores: solo si hubo texto.
         if (error.text) mensajes.push({ role: 'assistant', content: error.text });
         mensajes.push({
           role: 'user',
           content: `Esa respuesta no cumple el formato pedido (${motivo}). Responde de nuevo solo con el objeto correcto.`,
         });
       }
     }
   }
   ```
   Señalar: `error.cause` es un `TypeValidationError` (JSON válido que no cumple el schema) o un `JSONParseError` (ni siquiera es JSON); `error.text` es lo que respondió el modelo.
5. `src/asistente/asistente.controller.ts`: importar `ExtraccionFallidaError` junto a `LlmService` y envolver la llamada:
   ```typescript
   try {
     const filtros = await this.llm.extraer({
       schema,
       instrucciones: INSTRUCCIONES_FILTROS,
       texto: pregunta,
     });
     return { entendido: true, filtros, productos: this.productos.filtrar(filtros) };
   } catch (error) {
     if (!(error instanceof ExtraccionFallidaError)) throw error;
     // Plan B: una respuesta útil en vez de un 500.
     return {
       entendido: false,
       filtros: null,
       productos: [],
       sugerencia: 'No entendí la búsqueda. Prueba con algo como "polerón gris talla L".',
     };
   }
   ```
6. Repetir el `curl` de «polerón de 0 lucas». Resultado: `200` con `{ "entendido": false, "filtros": null, "productos": [], "sugerencia": "No entendí la búsqueda. ..." }`. En la terminal del servidor, dos `WARN [LlmService] Salida inválida (intento 1)` e `(intento 2)` con el error de Zod («Too small: expected number to be >0»).
7. Repetir el `curl` bueno de 3.4 («polerón gris talla L por menos de 35 lucas»): sigue devolviendo `PLN-GRI-L`, sin warnings.

## Decir sí o sí
- La estrategia tiene tres pasos. Uno: devolverle al modelo su respuesta con el error y pedirle que corrija, una sola vez (`reintentos = 1`, o sea máximo dos llamadas). Dos: si sigue sin cumplir, lanzar `ExtraccionFallidaError`. Tres: en el controlador, responder 200 con `entendido: false` y una sugerencia.
- Solo se corrige `NoObjectGeneratedError`. Un error de API key, de red o un 429 no se arregla pidiéndole otra cosa al modelo: esos se relanzan y llegan al filtro del módulo 2 (502 o 429).
- `maxRetries: 2` y la corrección son cosas distintas: `maxRetries` reintenta errores de red del proveedor; la corrección es una llamada nueva que se paga completa.
- El motivo se corta a 500 caracteres porque va al log y de vuelta al modelo.
- Con el mock el segundo intento falla igual (repite lo mismo); un modelo real normalmente corrige con el mensaje de error.

## Cierre
- Comprobación: `npx tsc --noEmit` sin errores; el `curl` de «polerón de 0 lucas» responde 200 con `entendido: false`.
- Siguiente: en 3.6 dejamos todo esto cubierto con tests que simulan respuestas buenas, malas y corregidas, sin gastar tokens.

## A fondo

### Anatomía de `NoObjectGeneratedError`
`generateText` lanza `NoObjectGeneratedError` cuando no puede convertir la respuesta en un objeto válido. En `ai` 7.0.186 trae estas propiedades:

- `message`: «No object generated: could not parse the response.» (no era JSON) o «No object generated: response did not match schema.» (JSON que no cumple).
- `cause`: el error original. Es un `JSONParseError` o un `TypeValidationError`.
- `text`: el texto que respondió el modelo.
- `response`, `usage` y `finishReason`: metadatos de la llamada. `usage` sirve para ver cuánto costó la respuesta que se descartó.

`extraer()` arma el `motivo` con `error.cause.message`, porque es más útil que el `message` genérico. Para «polerón de 0 lucas» con el mock, el motivo real es este (Zod lo formatea con saltos de línea):

```text
Type validation failed: Value: {"categoria":"poleron","precioMaxClp":0,"soloConStock":true}.
Error message: [
  {
    "origin": "number",
    "code": "too_small",
    "minimum": 0,
    "inclusive": false,
    "path": [
      "precioMaxClp"
    ],
    "message": "Too small: expected number to be >0"
  }
]
```

Y para una respuesta que no es JSON, como `???`:

```text
JSON parsing failed: Text: ???.
Error message: SyntaxError: Unexpected token '?', "???" is not valid JSON
```

Los dos traen lo que el modelo necesita para corregir: qué respondió, qué campo falló y por qué. Por eso se le devuelve tal cual, solo recortado.

### `isInstance()` y no `instanceof`
Los errores del AI SDK se reconocen con `NoObjectGeneratedError.isInstance(error)`. Por dentro, cada error lleva una marca con `Symbol.for('vercel.ai.error.AI_NoObjectGeneratedError')`. `Symbol.for` usa un registro global, así que la marca funciona aunque haya dos copias del paquete `ai` en `node_modules`. Con dos copias, `instanceof` fallaría, porque serían dos clases distintas.

`ExtraccionFallidaError` es nuestra y existe en un solo archivo, así que `instanceof` basta. `override name` sirve para que el log y el stack muestren `ExtraccionFallidaError` en vez de `Error`.

### El loop, llamada por llamada
Con `reintentos = 1`, el `for` hace como máximo dos vueltas. En la segunda llamada, el modelo recibe esta conversación:

1. `system`: `INSTRUCCIONES_FILTROS`.
2. `user`: «polerón de 0 lucas».
3. `assistant`: su respuesta anterior, `{"categoria":"poleron","precioMaxClp":0,"soloConStock":true}`.
4. `user`: «Esa respuesta no cumple el formato pedido (Type validation failed: ...). Responde de nuevo solo con el objeto correcto.»

Es la misma técnica que usarías con una persona: "esto me mandaste, esto está mal, corrígelo". El mensaje del asistente solo se agrega si `error.text` tiene contenido. Una respuesta vacía produce `error.text === ''`, y algunos proveedores rechazan un mensaje de asistente vacío.

¿Por qué el mock falla igual en la segunda vuelta? `ultimaPregunta()` lee el último mensaje del usuario, que ahora es el pedido de corrección. Ese texto contiene el JSON anterior, con `"precioMaxClp":0`. La regex del mock toma ese `0` como primer número y arma la misma respuesta. Un modelo real lee el error y corrige; en este caso lo esperable es que omita el precio.

### Tres mecanismos distintos
Hay tres cosas que se parecen y no son lo mismo:

- **`maxRetries: 2`**: el AI SDK repite la misma llamada HTTP si falla con un `APICallError` marcado como reintentable. Por defecto son los status 408, 409, 429 y 5xx. Espera entre intentos (2 segundos, después 4) y respeta el header `retry-after` si es razonable. Si agota los intentos, lanza `RetryError`.
- **`timeout: 30_000`**: corta la llamada si tarda demasiado. Termina en 504 por el filtro del módulo 2.
- **La corrección**: una llamada nueva, con más mensajes. Se paga completa y además tiene más tokens de entrada que la primera.

En el peor caso, un `/buscar` hace 2 llamadas a `generateText`, cada una con hasta 3 intentos HTTP. Por eso `reintentos` vale 1 y no 5: cada corrección suma latencia y costo, y si el modelo no corrigió a la primera, rara vez lo hace a la tercera.

### Por qué recortar el motivo a 500 caracteres
El mensaje de Zod incluye el valor completo que respondió el modelo. Si el modelo responde un texto largo, el motivo crece igual. Ese texto va a dos lugares: al log, donde ensucia, y de vuelta al modelo, donde se paga como tokens de entrada. 500 caracteres alcanzan para el campo que falló y la regla que rompió.

### Por qué el plan B responde 200
Un 500 dice "el servidor está roto", y no es el caso. Un 502 dice "el proveedor falló", y tampoco: respondió, solo que mal. Desde el punto de vista del cliente, la API funcionó y no entendió la búsqueda. `entendido: false` le deja al frontend decidir qué mostrar, y `sugerencia` le da algo útil a la persona.

Un 422 también sería defendible. Se eligió 200 para que el frontend trate el caso como una respuesta normal, sin pasar por su manejo de errores.

### Lo que el loop no cubre
- **Errores del proveedor** (`APICallError`, `RetryError`): se relanzan a propósito y los traduce el `LlmErrorFilter`.
- **`NoOutputGeneratedError`**: si el proveedor termina sin texto y con un `finishReason` distinto de `stop` (por ejemplo, un filtro de contenido), leer `resultado.output` lanza este error. No es `NoObjectGeneratedError`, así que no se corrige y termina en 502.
- **Respuesta cortada por largo** (`finishReason: 'length'`): el JSON queda incompleto y falla como `JSONParseError`. Pedir corrección rara vez ayuda; el arreglo es subir el límite de tokens o achicar el schema.

### La alternativa: reparar sin preguntar
`generateObject` tiene una opción `repairText`: una función que recibe el texto y el error y devuelve un texto arreglado, sin llamar de nuevo al modelo. En AI SDK 7, `generateObject` está marcado como obsoleto («Use `generateText` with an `output` setting instead.»), y `generateText` no tiene `repairText`. El loop de `extraer()` cumple ese rol pidiéndole la corrección al modelo. Reparar con código sirve para errores mecánicos, como quitar los backticks de Markdown. Para un error de contenido, como un precio de 0, hace falta que el modelo vuelva a pensar.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data
- https://ai-sdk.dev/docs/reference/ai-sdk-errors/ai-no-object-generated-error
