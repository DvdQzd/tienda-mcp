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
7. El mismo pipe sirve para la query. En `productos.controller.ts`, `stock-bajo` valida el umbral con `z.object({ umbral: z.coerce.number().int().min(0).optional() })` y `@Query(new ZodValidationPipe(umbralSchema))`. Demo: `curl -i 'localhost:3000/productos/stock-bajo?umbral=abc'` responde `400` (antes devolvía `[]`, porque `Number('abc')` es `NaN`).

## Decir sí o sí
- Validamos con el mismo Zod que usamos para el `.env` y para las herramientas MCP: una sola forma de validar en todo el proyecto.
- `trim()` antes de `min(1)`: una pregunta de puros espacios es una pregunta vacía. `max(2000)` pone un tope, porque cada carácter que se le manda al modelo cuesta.
- `@HttpCode(200)`: un `POST` en Nest responde 201 por defecto, y aquí no estamos creando nada.
- `AsistenteModule` no importa `LlmModule`: es global.
- Las instrucciones le dicen al modelo que todavía no tiene acceso al stock. Sin herramientas, un modelo inventa; eso lo resolvemos en el módulo 4, con casi la misma pregunta (sumándole la talla).
- Este endpoint es público y cada pregunta cuesta tokens. El límite por IP llega en el módulo 8.

## Cierre
- El `curl` responde `200` con el eco del mock y el uso; la pregunta vacía, `400`; `umbral=abc`, `400`.
- "Con el mock la respuesta llega al tiro, pero un modelo real se puede demorar varios segundos. En la próxima lección la mandamos por partes."
