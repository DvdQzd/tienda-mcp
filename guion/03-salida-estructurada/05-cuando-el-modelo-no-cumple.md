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
