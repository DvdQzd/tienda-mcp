# 3.1 El texto libre no le sirve a tu código

> Módulo 3 · Salida estructurada · 6 min · código: rama `modulo-03`

**Objetivo:** que se entienda por qué, para que el código pueda actuar, el modelo tiene que responder un objeto y no un párrafo.

## Antes de grabar
- Estado de partida: rama `modulo-02`, sin cambios. Esta lección no toca código.
- Sin Docker: el módulo 3 no usa Postgres ni Redis.
- `.env` con un proveedor real (`AI_PROVIDER=anthropic` u otro, `AI_MODEL` y su API key, como quedó al final del módulo 2). Con `mock` la respuesta es un eco y no se ve el párrafo.
- `npm run start:dev` corriendo. Una terminal para `curl` y otra con el REPL de Node (`node`).

## En pantalla
1. En la terminal, la pregunta de siempre al endpoint del módulo 2:
   ```bash
   curl -X POST localhost:3000/asistente/preguntar -H 'content-type: application/json' \
     -d '{"pregunta":"Busco un polerón gris talla L por menos de 35 lucas"}'
   ```
   Resultado: un párrafo amable (y que además dice que no tiene acceso al catálogo).
2. Pregunta en voz alta: «¿cómo saco de aquí la talla para buscar en el catálogo?». En el REPL de Node, el intento ingenuo:
   ```javascript
   const talla = (t) => /talla\s+(S|M|L|XL)\b/i.exec(t)?.[1];
   talla('polerón gris talla L');   // 'L'
   talla('tallita L');              // undefined
   talla('¿la L te queda?');        // undefined
   talla('talla l, o si no la M');  // 'l' (en minúscula, y se perdió la M)
   ```
3. Mostrar lo que de verdad necesita el código (en un comentario o en una nota, no se guarda en el repo):
   ```json
   { "categoria": "poleron", "color": "gris", "talla": "L", "precioMaxClp": 35000 }
   ```
4. Abrir el diagrama del `README.md` del módulo y recorrerlo rápido: schema con los datos del catálogo → `extraer()` → `filtrar()` → plan B si el modelo no cumple.

## Decir sí o sí
- Para que el código actúe necesita datos, no prosa. Un párrafo sirve para una persona; un `if` no puede leerlo.
- Parsear el texto del modelo con regex es una pelea perdida: la gente escribe «tallita», «la L», «35 lucas», «plomo».
- Es la regla del curso del módulo 1: **el modelo decide y redacta, el código ejecuta y garantiza.** Aquí el modelo entiende el mensaje y lo traduce a un objeto; el código busca con ese objeto.
- Lo que vamos a construir: `POST /asistente/buscar`, que devuelve los filtros que entendió el modelo y los productos que encontró el código.

## Cierre
- Comprobación: no hubo cambios de código; el REPL se cierra sin guardar nada (`git status` limpio).
- Siguiente: en 3.2 le pedimos al modelo exactamente ese objeto, con un schema de Zod, y lo recibimos ya validado y tipado.

## A fondo

### Prosa contra datos
Un modelo de lenguaje genera texto, token por token. Lo que devuelve `generateText` en el módulo 2 es un `string`. Para que el código actúe, ese texto tiene que convertirse en valores que un `if` pueda comparar: `talla === 'L'`, `precioClp <= 35000`.

Hay dos formas de hacer esa conversión. Una es dejar que el modelo escriba como quiera y parsear después. La otra es pedirle desde el principio un formato que el código entiende. La segunda se llama salida estructurada (structured output): el modelo responde un objeto JSON con una forma acordada de antemano.

### Por qué fallan los regex del REPL
Cada caso del paso 2 falla por una razón distinta, y eso es lo que importa mostrar:

- `tallita L`: la regex exige `talla` seguido de espacios. «tallita» tiene letras en medio, así que no hay coincidencia.
- `¿la L te queda?`: no aparece la palabra «talla». La persona dijo la talla, pero no con la palabra que esperabas.
- `talla l, o si no la M`: el flag `i` acepta la `l` minúscula y la devuelve tal cual. Además `exec` se queda con la primera coincidencia, así que la M se pierde.

Cada arreglo agrega un caso nuevo a la regex. Y todavía faltan colores («plomo»), precios («35 lucas», «35 mil», «$35.000») y negaciones («cualquiera menos negro»). El modelo ya entiende todo eso. Lo único que le falta es entregarlo en un formato que el código pueda leer.

### Tres niveles de "pedir JSON"
No todo "responde en JSON" es igual. De menos a más control:

1. **Pedirlo en el prompt.** «Responde solo con JSON». El modelo suele obedecer, pero a veces agrega una frase antes o envuelve el JSON en un bloque de Markdown con tres backticks. Ese texto no se puede parsear directo.
2. **Modo JSON.** El proveedor garantiza que la respuesta es JSON válido, pero no qué campos trae. En el código del proveedor de OpenAI del AI SDK se ve: si pides JSON sin schema, manda `{ type: "json_object" }`.
3. **JSON Schema.** Le mandas al proveedor la forma exacta del objeto: qué campos, de qué tipo, qué valores permitidos. Según el proveedor y el modo, el modelo queda forzado a cumplirla mientras genera o solo la usa como guía. La lección 3.2 muestra qué hace cada proveedor del curso.

El AI SDK usa el nivel 3 cuando le pasas `Output.object({ schema })`. Además, cuando vuelve la respuesta, la valida con tu schema de Zod. Esa validación final es la que de verdad protege al código, porque no depende del proveedor.

### El objeto que vamos a pedir
El JSON del paso 3 es el contrato entre el modelo y el código:

- `categoria`: uno de los valores que existen en el catálogo, `polera` o `poleron`, sin tilde, porque así está en `PRODUCTOS`.
- `color` y `talla`: también valores del catálogo. Si el modelo pudiera escribir cualquier string, «Gris» o «plomo» no coincidirían con `'gris'` en el filtro.
- `precioMaxClp`: un número entero en pesos. El nombre lleva la unidad para que nadie dude si son miles o pesos.
- Lo que la persona no dijo, no viene. Un campo ausente significa "no filtres por esto".

En la lección 3.3 se suma `soloConStock`, que tiene valor por defecto `true`.

### ¿Y tool calling?
Tool calling (que el modelo pida ejecutar una función, módulo 4) también produce JSON que cumple un schema. De hecho, uno de los modos de Anthropic en el AI SDK fuerza una herramienta llamada `json` para conseguir salida estructurada (se ve en 3.2). La diferencia es de intención. Con tool calling el modelo pide una acción y tú decides si la ejecutas. Con salida estructurada solo quieres datos de vuelta. Para "entiende este mensaje y dame filtros", salida estructurada es lo directo.

### Errores típicos
- **El modelo responde JSON dentro de un bloque Markdown.** Pasa cuando lo pides solo en el prompt. `JSON.parse` falla con `Unexpected token`. Con `Output.object` el AI SDK lanza `NoObjectGeneratedError` (lección 3.5).
- **Campos con valores que el código no espera**, como `"talla": "large"`. Por eso los valores permitidos se fijan en el schema (3.3) y no en el prompt.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data
- https://json-schema.org/understanding-json-schema/reference/object
