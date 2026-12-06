# 2.4 El primer endpoint

> Módulo 2 · Una capa de LLM inyectable · 10 min · código: rama `modulo-02`

**Objetivo:** exponer `POST /asistente/preguntar` con el body validado por Zod y las instrucciones del asistente.

## Antes de grabar
- Estado de partida: fin de la lección 2.3 (`LlmService` exportado por `LlmModule`, que es global).
- Sin Docker. `.env` con `AI_PROVIDER=mock` (o sin `.env`).
- Archivo abierto: `src/app.module.ts`. Una terminal con `npm run start:dev` y otra para los `curl`.

## En pantalla
1. Crear `src/common/zod-validation.pipe.ts`: `ZodValidationPipe` recibe un schema, hace `safeParse` y, si falla, lanza `BadRequestException` con un mensaje por cada problema (`pregunta: ...`).
2. Crear `src/asistente/asistente.controller.ts` con las instrucciones y el schema:

```typescript
const INSTRUCCIONES = `Eres el asistente de una tienda online chilena de poleras y polerones.
Responde en español de Chile, breve y amable.
Todavía no tienes acceso al catálogo ni al stock: si te preguntan por eso, dilo con honestidad.`;

const preguntaSchema = z.object({
  pregunta: z.string().trim().min(1).max(2000),
});
type PreguntaDto = z.infer<typeof preguntaSchema>;
```

3. En el mismo archivo, el controlador con `preguntar`:

```typescript
@Controller('asistente')
export class AsistenteController {
  constructor(private readonly llm: LlmService) {}

  @Post('preguntar')
  @HttpCode(200)
  async preguntar(@Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto) {
    const { texto, uso } = await this.llm.generar({ instrucciones: INSTRUCCIONES, pregunta });
    return { respuesta: texto, uso };
  }
}
```

4. Crear `src/asistente/asistente.module.ts` (`@Module({ controllers: [AsistenteController] })`) y agregar `AsistenteModule` a los `imports` de `AppModule`.
5. Demo, pregunta válida:

```bash
curl -X POST localhost:3000/asistente/preguntar -H 'content-type: application/json' \
  -d '{"pregunta":"¿Tienen polerones grises?"}'
```

   Respuesta esperada: `{"respuesta":"[mock] Recibí tu pregunta: «¿Tienen polerones grises?». Configura AI_PROVIDER para usar un modelo real.","uso":{"entrada":37,"salida":14}}`

6. Demo, pregunta de puros espacios (`-d '{"pregunta":"   "}'`): responde `400` con `"message":["pregunta: Too small: expected string to have >=1 characters"]`.
7. El mismo pipe sirve para la query. En `productos.controller.ts`, `stock-bajo` valida el umbral con `z.object({ umbral: vacioEsNoEnviado(z.coerce.number().int().min(0).optional()) })` y `@Query(new ZodValidationPipe(umbralSchema))`. `vacioEsNoEnviado` vive junto al pipe: convierte `''` en `undefined`, así `?umbral=` vacío usa el 5 por defecto. Demo: `curl -i 'localhost:3000/productos/stock-bajo?umbral=abc'` responde `400` (antes devolvía `[]`, porque `Number('abc')` es `NaN`).

## Decir sí o sí
- Validamos con el mismo Zod que usamos para el `.env` y para las herramientas MCP: una sola forma de validar en todo el proyecto.
- `trim()` antes de `min(1)`: una pregunta de puros espacios es una pregunta vacía. `max(2000)` pone un tope, porque cada carácter que se le manda al modelo cuesta.
- `@HttpCode(200)`: un `POST` en Nest responde 201 por defecto, y aquí no estamos creando nada.
- `AsistenteModule` no importa `LlmModule`: es global.
- Las instrucciones le dicen al modelo que todavía no tiene acceso al stock. Sin herramientas, un modelo inventa; eso lo resolvemos en el módulo 4, con casi la misma pregunta (sumándole la talla).
- Este endpoint es público y cada pregunta cuesta tokens. El límite por IP llega en el módulo 8.

## Cierre
- El `curl` responde `200` con el eco del mock y el uso; la pregunta vacía, `400`; `umbral=abc`, `400`; `umbral=` vacío, lo mismo que sin umbral.
- "Con el mock la respuesta llega al tiro, pero un modelo real se puede demorar varios segundos. En la próxima lección la mandamos por partes."

## A fondo

### El viaje de un POST /asistente/preguntar
Cuando llega `curl -X POST localhost:3000/asistente/preguntar -H 'content-type: application/json' -d '{"pregunta":"¿Tienen polerones grises?"}'`:

1. Express parsea el body. Nest registra `express.json()` y `express.urlencoded()`: con `content-type: application/json` el body queda como objeto.
2. Nest busca la ruta: `@Controller('asistente')` más `@Post('preguntar')`.
3. Corren, en orden, middlewares, guards, interceptors y pipes. Aquí solo hay un pipe: `ZodValidationPipe`.
4. El pipe valida el body. Si falla, lanza `BadRequestException` y el handler nunca corre.
5. El handler recibe `{ pregunta }` ya validado y llama a `this.llm.generar(...)`.
6. Lo que devuelve el handler (`{ respuesta, uso }`) Nest lo serializa como JSON con el status de `@HttpCode(200)`.
7. Si algo lanza una excepción en el camino, la atrapan los filtros de excepciones. Por ahora solo está el de Nest (en la 2.6 sumamos `LlmErrorFilter`).

### Cómo funciona ZodValidationPipe
Un pipe es una clase con `transform(value, metadata)`. Nest lo llama con el valor del parámetro y usa lo que devuelve. Puede validar, transformar o las dos cosas.

`@Body(new ZodValidationPipe(preguntaSchema))` aplica el pipe solo a ese parámetro. Al pasar una instancia con `new`, Nest no la crea por inyección de dependencias: es un objeto común con el schema adentro. Sirve aquí porque el pipe no necesita nada inyectado.

Dentro, `safeParse` no lanza: devuelve `{ success, data }` o `{ success, error }`. Con error, el pipe arma un mensaje por cada problema, con la ruta del campo (`pregunta`) o `body` si el problema es el objeto entero. `new BadRequestException([...])` produce este JSON (lo comprobé):

```json
{"message":["pregunta: Too small: expected string to have >=1 characters"],"error":"Bad Request","statusCode":400}
```

Que devuelva `resultado.data` importa: el handler recibe el valor transformado por Zod. Con `trim()`, `'  hola  '` llega como `'hola'`.

### Mensajes reales de Zod 4 para este schema
Los saqué con `zod` 4.6.7:

| Body | Mensaje |
| --- | --- |
| `{"pregunta":"   "}` | `pregunta: Too small: expected string to have >=1 characters` |
| `{}` | `pregunta: Invalid input: expected string, received undefined` |
| sin body | `body: Invalid input: expected object, received undefined` |
| 2001 caracteres | `pregunta: Too big: expected string to have <=2000 characters` |

### Por qué Zod y no class-validator
La receta clásica de Nest es `ValidationPipe` con clases DTO y decoradores de `class-validator`. Funciona, pero agrega dos librerías y una segunda forma de describir datos. El proyecto ya usa Zod para el `.env` y para las herramientas MCP, y desde el módulo 3 lo va a usar para la salida estructurada del modelo. Un solo lenguaje de schemas, y `z.infer` da el tipo sin escribirlo dos veces (`PreguntaDto`).

El costo: `ValidationPipe` se puede registrar global y lee el tipo desde la metadata. `ZodValidationPipe` hay que ponerlo en cada parámetro, con su schema.

### @HttpCode(200)
En Nest, un `@Post()` responde 201 Created por defecto. 201 dice que se creó un recurso. Una pregunta al asistente no crea nada, así que 200 describe mejor lo que pasa.

### El umbral de stock-bajo
`@Query(new ZodValidationPipe(umbralSchema))` valida el objeto de query completo. `z.coerce.number()` aplica `Number(valor)` antes de validar: `'3'` pasa a 3. `'abc'` pasa a `NaN`, y Zod 4 lo rechaza con `Invalid input: expected number, received NaN`. Por eso ahora responde 400.

Antes el controlador hacía `umbral ? Number(umbral) : undefined`. Con `abc`, `stockBajo(NaN)` filtraba `p.stock <= NaN`, que siempre es `false`, y devolvía `[]`.

Ojo con `?umbral=` (vacío). Express lo entrega como `''`, y `Number('')` es 0, no `NaN`. Con `z.coerce.number()` solo, la respuesta traería solo los productos sin stock (hoy, `POL-BLA-M`). Antes, el string vacío caía en el valor por defecto de 5. Por eso el schema envuelve el número con `vacioEsNoEnviado`, en `src/common/zod-validation.pipe.ts`:

```ts
export const vacioEsNoEnviado = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema);
```

`z.preprocess` corre antes que el schema de adentro. `''` pasa a `undefined`, `.optional()` lo acepta y `stockBajo(umbral = 5)` usa su valor por defecto. Es la misma regla del `.env` de la 1.5: `VARIABLE=` vacía cuenta como no definida. `'abc'` no es vacío, sigue hasta `z.coerce.number()` y responde 400 como antes. Un espacio (`?umbral=%20`) no es `''`: `Number(' ')` es 0. Lo dejamos así, igual que en el `.env`.

Se podría hacer en el pipe, solo para la query: Nest le pasa `metadata.type` (`'body'` o `'query'`). Preferimos el helper porque queda a la vista: el schema de cada campo dice que vacío es no enviado.

### Errores típicos
- Olvidar `-H 'content-type: application/json'` en curl. Con `-d`, curl manda `application/x-www-form-urlencoded`. Express lo parsea como formulario, el JSON entero queda como nombre de un campo y la respuesta es `pregunta: Invalid input: expected string, received undefined`.
- Responder 201 en vez de 200: falta `@HttpCode(200)`.
- `TypeError: Cannot read properties of undefined (reading 'generar')`: Nest no pudo inyectar `LlmService` en el controlador. Pasa si el compilador no emite la metadata de decoradores (ver la 2.7).
- La primera petición es lenta con un modelo real y rápida con el mock. Es normal: `generar` espera la respuesta completa. Lo resuelve el streaming de la 2.5.

### Para leer más
- https://docs.nestjs.com/pipes
- https://zod.dev/api
