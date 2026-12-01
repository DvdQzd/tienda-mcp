# 3.2 Output.object con Zod

> Módulo 3 · Salida estructurada · 12 min · código: rama `modulo-03`

**Objetivo:** escribir `LlmService.extraer()`, que le pide al modelo un objeto con un schema de Zod y lo devuelve validado y tipado, y enseñarle al mock a responder JSON.

## Antes de grabar
- Estado de partida: rama `modulo-02` (o el final de 3.1, que es lo mismo).
- No hace falta tener el servidor corriendo ni Docker. `.env` da lo mismo en esta lección.
- Archivos abiertos: `src/llm/llm.service.ts` y `src/llm/modelo-mock.ts`.

## En pantalla
1. `src/llm/llm.service.ts`: sumar `Output` al import de `'ai'` y agregar `import type { z } from 'zod';`.
2. Debajo de `Respuesta`, la interfaz de entrada (el campo `reintentos` llega en 3.5):
   ```typescript
   export interface Extraccion<S extends z.ZodType> {
     schema: S;
     instrucciones?: string;
     texto: string;
   }
   ```
3. Dentro de `LlmService`, después de `transmitir()`, la primera versión de `extraer()`:
   ```typescript
   async extraer<S extends z.ZodType>({ schema, instrucciones, texto }: Extraccion<S>): Promise<z.infer<S>> {
     const resultado = await generateText({
       model: this.modelo,
       instructions: instrucciones,
       messages: [{ role: 'user', content: texto }],
       output: Output.object({ schema }),
       // OpenAI usa por defecto un modo estricto que exige que todos los campos sean
       // obligatorios, y nuestros filtros son opcionales. Sin modo estricto, si el modelo
       // no cumple el schema, lo corrige el reintento (lección 3.5).
       providerOptions: { openai: { strictJsonSchema: false } },
       maxRetries: 2,
       timeout: 30_000,
     });
     return resultado.output as z.infer<S>; // ya validado contra el schema
   }
   ```
   Señalar: es el mismo `generateText` que usa `generar()` desde el módulo 2, con `output` además. Se usa `messages` en vez de `prompt` porque en 3.5 vamos a agregar más mensajes a la conversación. `providerOptions` solo lo lee el proveedor que nombra: con Anthropic o Google no hace nada.
4. `src/llm/modelo-mock.ts`: explicar que `Output.object` hace que el AI SDK le mande al modelo `responseFormat: { type: 'json', schema }`, con el schema ya convertido a JSON Schema. El mock lo va a leer igual que un proveedor real.
5. Extraer la lectura del último mensaje del usuario a `ultimaPregunta()` y dejar `responder()` usándola:
   ```typescript
   function ultimaPregunta(opciones: LanguageModelV4CallOptions): string {
     const ultimoUsuario = [...opciones.prompt].reverse().find((m) => m.role === 'user');
     return (
       ultimoUsuario?.content
         .map((parte) => (parte.type === 'text' ? parte.text : ''))
         .join(' ')
         .trim() ?? ''
     );
   }

   function responder(opciones: LanguageModelV4CallOptions): string {
     return `[mock] Recibí tu pregunta: «${ultimaPregunta(opciones)}». Configura AI_PROVIDER para usar un modelo real.`;
   }
   ```
6. En `doGenerate`, si piden JSON, responder JSON:
   ```typescript
   const texto =
     opciones.responseFormat?.type === 'json' && opciones.responseFormat.schema
       ? JSON.stringify(rellenarSchema(opciones.responseFormat.schema, ultimaPregunta(opciones)))
       : responder(opciones);
   ```
7. Al final del archivo, el comentario que explica qué imita el mock, la interfaz `PropiedadSchema`, `rellenarSchema()` y `normalizar()` (copiar todo ese bloque de la rama `modulo-03`; no hace falta tipearlo en cámara). Recorrerlas: por cada propiedad del JSON Schema, si es `enum` elige el valor que aparece tal cual en el texto; si es número toma el primer número (y multiplica por 1000 si dice «lucas» o «mil»); si tiene `default`, lo usa.
8. Terminal: `npx tsc --noEmit` → sin errores.

## Decir sí o sí
- El AI SDK convierte el schema de Zod en JSON Schema y se lo manda al proveedor. Cuando vuelve la respuesta, la valida con el mismo schema: `resultado.output` ya pasó por Zod y viene tipado.
- Cada `.describe()` del schema viaja dentro del JSON Schema y el modelo lo lee como instrucción: «"35 lucas" = 35000» es una línea de documentación que también es un prompt.
- Si el modelo no cumple, `generateText` lanza un error en vez de devolver basura. Qué hacer con ese error es la lección 3.5.
- El mock es muy básico a propósito: no entiende «plomo» ni plurales como «polerones». Sirve para seguir el curso sin API key y para mostrar, por contraste, qué aporta un modelo real.

## Cierre
- Comprobación: `npx tsc --noEmit` sin errores. Todavía nadie llama a `extraer()`; lo probamos con un endpoint en 3.4.
- Siguiente: en 3.3 armamos el schema de verdad, con los colores, tallas y categorías que existen en el catálogo.
