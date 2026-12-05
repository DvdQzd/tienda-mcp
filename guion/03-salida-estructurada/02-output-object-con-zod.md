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

## A fondo

### Qué es JSON Schema
JSON Schema es un estándar para describir la forma de un JSON, escrito también en JSON. Es el idioma que entienden los proveedores. Las palabras clave que aparecen en este módulo:

- `type`: `"object"`, `"string"`, `"integer"`, `"number"`, `"boolean"`.
- `properties`: los campos de un objeto, cada uno con su propio schema.
- `required`: la lista de campos obligatorios. Si no está, todos los campos son opcionales.
- `additionalProperties: false`: prohíbe campos que no estén en `properties`.
- `enum`: la lista cerrada de valores permitidos.
- `description`: texto libre. Para un validador no significa nada; para un modelo es una instrucción.
- `default`, `minimum`, `maximum`, `exclusiveMinimum`: valor por defecto y límites numéricos.

Hay varias versiones del estándar (draft 7, 2020-12). El AI SDK genera draft 7.

### De Zod a JSON Schema: el camino real
Zod vive en TypeScript; el proveedor necesita JSON Schema. La conversión pasa así en `ai` 7.0.186 y `@ai-sdk/provider-utils` 5.0.86:

1. `Output.object({ schema })` llama a `asSchema(schema)`. Esa función detecta que es Zod porque el objeto trae `~standard.vendor === 'zod'`.
2. Para Zod 4 usa `toJSONSchema(schema, { target: 'draft-7', io: 'input', reused: 'inline' })`, la función oficial de Zod.
3. Después recorre el resultado y pone `additionalProperties: false` en cada objeto.
4. Guarda también un `validate` que llama a `safeParseAsync` de Zod. Ese es el que valida la respuesta.

Con el schema de la lección 3.3, dos campos quedan así (salida real, generada con las librerías del proyecto):

```json
"precioMaxClp": {
  "description": "Precio máximo en pesos chilenos. \"35 lucas\" o \"35 mil\" = 35000.",
  "type": "integer",
  "exclusiveMinimum": 0,
  "maximum": 9007199254740991
},
"soloConStock": {
  "default": true,
  "description": "false solo si la persona pide ver también lo agotado",
  "type": "boolean"
}
```

Fíjate en cuatro cosas:

- `.int()` se convierte en `"type": "integer"` más un `maximum` igual a `Number.MAX_SAFE_INTEGER`.
- `.positive()` se convierte en `"exclusiveMinimum": 0` (mayor que 0, no mayor o igual).
- `.describe()` se convierte en `description`.
- El schema completo no tiene `required`. Los campos `.optional()` no son obligatorios. Y como se usa `io: 'input'` (la forma de la entrada a Zod, no de la salida), `soloConStock` con `.default(true)` tampoco lo es: si falta, Zod lo completa.

### Qué viaja y qué vuelve
`generateText` le pasa al modelo `responseFormat: { type: 'json', schema }`, con ese JSON Schema. Las `instructions` se convierten en un mensaje de sistema. Cada proveedor traduce eso a su API (siguiente sección).

Cuando vuelve la respuesta, `generateText` toma el texto y hace dos pasos:

1. `safeParseJSON`: parsea el texto. Si no es JSON, el error es `JSONParseError` y el mensaje queda en «No object generated: could not parse the response.».
2. `safeValidateTypes`: valida con Zod. Si no cumple, el error es `TypeValidationError` y el mensaje queda en «No object generated: response did not match schema.».

En los dos casos lanza `NoObjectGeneratedError`, con el error original en `cause`. Si todo sale bien, `resultado.output` es lo que devolvió Zod: con los `default` aplicados y sin claves que no estén en el schema.

Un detalle importante: el parseo ocurre después de la llamada al modelo, fuera del ciclo de reintentos. `maxRetries: 2` no vuelve a llamar al modelo por una respuesta inválida. Eso lo resuelve la lección 3.5.

El `as z.infer<S>` del `return` es un cast de TypeScript; no hace nada en runtime. La garantía de que el objeto cumple el schema viene de la validación de Zod que acabas de ver.

### Cómo cada proveedor fuerza (o no) el schema
Esto se verificó armando el request real de cada proveedor con un `fetch` falso, sin red. Con el schema de filtros:

- **OpenAI** (`@ai-sdk/openai` 4.0.126). El proveedor por defecto usa la Responses API (`POST /v1/responses`). Manda `text.format: { type: "json_schema", strict, name: "response", schema }`. `strict` sale de `strictJsonSchema` y vale `true` si no dices nada. En modo estricto OpenAI restringe la generación al schema, pero exige reglas: todos los campos en `required`, `additionalProperties: false` en cada objeto, y los opcionales se emulan con un tipo unión con `null`. Nuestro schema no tiene `required`, así que en modo estricto OpenAI lo rechaza con un 400. Con `strictJsonSchema: false` manda `strict: false`: el schema guía al modelo, pero no lo obliga.
- **Anthropic** (`@ai-sdk/anthropic` 4.0.112, con un modelo como `claude-haiku-5-5`, el ejemplo del `.env.example`). Si el modelo soporta salida estructurada nativa, manda `output_config.format: { type: "json_schema", schema }`. Anthropic usa decodificación restringida (constrained decoding): solo deja generar tokens que respetan el schema. Pero no acepta palabras como `minimum`, `maximum` o `exclusiveMinimum`. El AI SDK las saca y las agrega al final de la descripción. En el request real, `precioMaxClp` queda sin límites y con esta descripción: «Precio máximo en pesos chilenos. "35 lucas" o "35 mil" = 35000.\nmaximum: 9007199254740991; exclusive minimum: 0.». O sea, Claude podría devolver `0` y solo Zod lo atraparía.
- **Anthropic, plan alternativo.** Si el modelo no soporta el modo nativo, o el schema tiene más de 10 propiedades opcionales (entre otros casos), el AI SDK usa una herramienta llamada `json` («Respond with a JSON object.») cuyo `inputSchema` es tu schema. Se controla con `providerOptions.anthropic.structuredOutputMode` (`'auto'`, `'outputFormat'` o `'jsonTool'`).
- **Google** (`@ai-sdk/google` 4.0.129). Manda `generationConfig.responseMimeType: "application/json"` y `responseJsonSchema` con el schema casi igual. Según la documentación de Gemini, el modelo genera JSON válido que sigue el schema, pero «ignora las propiedades no soportadas». `exclusiveMinimum` no está en su lista de soportadas.

La conclusión práctica: ningún proveedor te libra de validar. Por eso la validación con Zod dentro del AI SDK es la que manda, y por eso el reintento de 3.5 sirve con los tres.

### Por qué `strictJsonSchema: false` y no `.nullable()`
La alternativa para usar el modo estricto de OpenAI sería cambiar `.optional()` por `.nullable()`: todos los campos obligatorios, y `null` cuando la persona no dijo nada. Tiene costos:

- El modelo tiene que escribir todas las claves, aunque sea con `null`.
- `filtrar()` recibiría `null`. La condición `filtros.precioMaxClp === undefined` no lo cubre, y `p.precioClp <= null` compara contra `0`: no saldría ningún producto.
- El schema dejaría de ser igual para los tres proveedores.

El costo de la opción elegida es que con OpenAI pierdes la garantía del modo estricto. El reintento de 3.5 cubre ese hueco.

`providerOptions` es un objeto por proveedor. El proveedor de Anthropic solo lee `providerOptions.anthropic`, y el de Google solo `providerOptions.google`. Por eso la clave `openai` no les afecta.

### El mock lee lo mismo que un proveedor
`crearModeloMock()` recibe las mismas opciones que recibiría OpenAI o Claude. Si `responseFormat.type` es `'json'`, `rellenarSchema()` recorre `schema.properties`:

- Si la propiedad tiene `enum`, busca un valor que aparezca como palabra exacta en el texto normalizado (minúsculas y sin tildes).
- Si es `number` o `integer`, toma el primer número con la regex `/(\d[\d.]*)\s*(lucas|mil)?/i` y multiplica por 1000 si sigue «lucas» o «mil».
- Si no, usa el `default`.

Resultados reales con el schema del catálogo: «Busco un polerón gris talla L por menos de 35 lucas» da los cinco campos bien. «polerones grises» no da nada (plural). «polera blanca talla M» no da color («blanca» no es «blanco»). «2 polerones de 30 lucas» da `precioMaxClp: 2`, porque toma el primer número. El texto del mock también pasa por la validación de Zod, igual que el de un modelo real.

### Errores típicos
- **El modelo envuelve el JSON en Markdown** (tres backticks y `json`). El parseo falla con `JSONParseError` («Unexpected token '`'»), envuelto en `NoObjectGeneratedError`. Es más común cuando el proveedor no fuerza el formato.
- **OpenAI con modo estricto y campos opcionales.** Si quitas `strictJsonSchema: false`, OpenAI responde 400 porque falta `required`. Llega como `APICallError` 400 al `LlmErrorFilter`, que responde 502 con «Revisa AI_MODEL». El mensaje confunde: el problema es el schema, no el modelo. El texto exacto del 400 no lo verifiqué.
- **Respuesta vacía por filtro de contenido.** Si el proveedor termina con un `finishReason` distinto de `stop` y sin texto, no hay nada que parsear. Al leer `resultado.output` el AI SDK lanza `NoOutputGeneratedError` («No output generated.»), que no es `NoObjectGeneratedError`. Termina en el filtro como 502.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data
- https://zod.dev/json-schema
- https://ai-sdk.dev/providers/ai-sdk-providers/openai
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs
