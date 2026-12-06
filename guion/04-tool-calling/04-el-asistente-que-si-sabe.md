# 4.4 El asistente que sí sabe

> Módulo 4 · Tool calling · 12 min · código: rama `modulo-04`

**Objetivo:** exponer `POST /asistente/chat` y ver al asistente responder con stock y precios reales.

## Antes de grabar
- Estado de partida: lo que quedó en 4.3.
- Primero con `.env` en `mock`; a la mitad se cambia a un proveedor real (`AI_PROVIDER`, `AI_MODEL` y la API key). Tener los dos `.env` a mano.
- `npm run start:dev` corriendo.
- Abiertos: `src/asistente/asistente.controller.ts`, `src/llm/modelo-mock.ts` y `src/productos/productos.service.ts`.
- Ensayar la pregunta con el modelo real.

## En pantalla
1. En el controlador, `INSTRUCCIONES_CHAT`:
   ```ts
   const INSTRUCCIONES_CHAT = `Eres el asistente de una tienda online chilena de poleras y polerones.
   Responde en español de Chile, breve y amable. Precios en pesos chilenos, con formato $12.990.
   Para cualquier dato de productos, precios o stock usa las herramientas: nunca inventes ni supongas.
   Si una herramienta falla, revisa lo que enviaste y corrige antes de rendirte.`;
   ```
2. Inyectar `ProductosHerramientas` en el constructor y agregar el endpoint:
   ```ts
   @Post('chat')
   @HttpCode(200)
   async chat(@Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto) {
     const resultado = await this.llm.conversar({
       instrucciones: INSTRUCCIONES_CHAT,
       pregunta,
       herramientas: this.herramientas.paraAiSdk(),
       maxPasos: 5,
     });
     return { respuesta: resultado.texto, pasos: resultado.pasos, uso: resultado.uso };
   }
   ```
3. El mock aprende a pedir herramientas (`modelo-mock.ts`): `llamarHerramienta()` devuelve un `tool-call` a la primera herramienta cuando el último mensaje es del usuario, y `responder()` resume los resultados cuando el último mensaje es de rol `tool`. Así se ve el loop sin API key.
4. Con `mock`:
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Tienen polerones grises en talla L?"}'
   ```
   Se espera `"respuesta": "[mock] Consulté: buscar_productos (7 resultados)…"` y `"pasos": [{ "herramienta": "buscar_productos", "entrada": {}, "ok": true }]`. En la terminal del servidor: `tool buscar_productos ok`.
5. Antes del modelo real, un detalle de la búsqueda. Un modelo escribe como habla: va a buscar "polerones grises", y `buscar()` comparaba cada palabra tal cual, así que en plural no encontraba nada. En `productos.service.ts`, `buscar()` ahora:
   - pasa cada palabra a singular con `variantesDeBusqueda()` ("polerones" → poleron, "grises" → gris) y agrega la otra terminación ("negra" también busca "negro");
   - compara cada variante contra palabras completas, no como pedazo de texto: "polera" no calza con "poleron";
   - trata `s`, `m`, `l` y `xl` como talla exacta (`TALLAS`), e ignora la palabra "talla".
   ```bash
   curl 'localhost:3000/productos?q=polerones%20grises%20talla%20l'   # solo PLN-GRI-L
   ```
6. Cambiar el `.env` a un proveedor real, reiniciar y repetir el `curl`. Se espera una respuesta con los polerones grises: talla L (2 unidades) y XL (6), a $29.990. Recorrer los `pasos` y el `uso`.
7. Para comparar: la misma pregunta a `/asistente/preguntar` sigue diciendo que no tiene acceso al catálogo.

## Decir sí o sí
- Las instrucciones dicen "para cualquier dato de productos usa las herramientas, nunca inventes". La herramienta da los datos; las instrucciones hacen que el modelo la use.
- Los `pasos` sirven para depurar y para mostrarle al usuario qué consultó el asistente.
- El mock siempre llama a la primera herramienta y no redacta nada: sirve para ver el flujo, no para juzgar respuestas.
- Mira el `uso`: son al menos dos llamadas al modelo, y se cobran las dos.
- Las herramientas las usa un modelo, que no escribe como un formulario: plurales, femenino, "talla l". Una búsqueda simple y predecible que entienda eso evita respuestas de "no tenemos" cuando sí hay. Las tallas van como palabra exacta: si no, la "l" encontraría cualquier nombre con l.
- Se compara por palabra completa. Si no, "poleras" traería también los polerones.

## Cierre
- El `curl` con el modelo real responde con stock y precio que coinciden con `GET /productos?q=gris`.
- "¿Y si el modelo pide algo que no existe, como un SKU mal escrito? Eso vemos en la siguiente."

## A fondo

### El recorrido completo de un `POST /asistente/chat`
1. Express recibe el body. `ZodValidationPipe(preguntaSchema)` exige `pregunta` de 1 a 2.000 caracteres (después de `trim`). Si no cumple, 400 antes de tocar el modelo.
2. `chat()` llama a `conversar()` con `INSTRUCCIONES_CHAT`, la pregunta, las herramientas de `paraAiSdk()` y `maxPasos: 5`.
3. El AI SDK manda el paso 1: un mensaje `system` con las instrucciones, uno `user` con la pregunta y las tres herramientas.
4. El modelo pide, por ejemplo, `buscar_productos` con `{ "texto": "polerón gris talla L" }`. El AI SDK valida, ejecuta `this.productos.buscar(texto)` y obtiene un arreglo de `Producto`.
5. Ese arreglo vuelve al modelo como `{ type: "json", value: [...] }`. Con Anthropic, por ejemplo, viaja serializado como string dentro de un `tool_result`.
6. El modelo redacta la respuesta con los datos. `finishReason: "stop"`, fin del loop.
7. `chat()` arma `{ respuesta, pasos, uso }` (y desde 4.6, `completa`). Nest responde 200.

Si el proveedor falla (API key mala, 429, timeout), el error sale de `generateText` y lo atrapa `LlmErrorFilter`, que está en el controlador con `@UseFilters`. Si falla una **herramienta**, en cambio, el error no sale: queda dentro del loop (4.5).

### Lo que devuelve una herramienta también cuesta
El resultado de `buscar_productos` entra completo al siguiente request, como tokens de entrada. Hoy son a lo más 7 productos. Con un catálogo real, una búsqueda sin texto devolvería miles de filas en cada paso. Hay dos defensas:
- Que el service limite y recorte: paginar, devolver solo los campos útiles.
- `toModelOutput` en `tool()` (existe en AI SDK 7): transforma lo que ve el modelo sin cambiar lo que devuelve `execute`. El proyecto no lo usa.

### Las instrucciones y las herramientas trabajan juntas
`INSTRUCCIONES_CHAT` tiene cuatro líneas y cada una cumple un rol:
- "Precios en pesos chilenos, con formato $12.990". La herramienta devuelve `precioClp: 29990`; el formato lo pone el modelo.
- "Para cualquier dato de productos, precios o stock usa las herramientas: nunca inventes ni supongas". Sin esto, un modelo puede responder "sí, tenemos polerones grises" de memoria.
- "Si una herramienta falla, revisa lo que enviaste y corrige". Prepara 4.5.

Por defecto el AI SDK usa `toolChoice: 'auto'`: el modelo decide si llama o no. Existen `'required'` (obliga a llamar alguna) y `'none'`. `'required'` no sirve aquí: aplicado a todos los pasos, el modelo nunca podría terminar con un texto.

### El mock: cómo imita el loop
`crearModeloMock()` revisa el último mensaje del prompt que recibe:
- Si es del usuario y hay herramientas, `llamarHerramienta()` devuelve un `tool-call` a la **primera** (`buscar_productos`, por el orden de las llaves del objeto). La entrada la arma `rellenarSchema()`, que solo rellena enums, números y defaults. `texto` es un string libre, así que queda `{}`: catálogo completo, 7 resultados.
- Si es de rol `tool`, `responder()` resume: "[mock] Consulté: buscar_productos (7 resultados)...".

Nada de eso decide algo. Sirve para ver el flujo y los logs sin API key, nunca para evaluar la calidad de una respuesta.

### La búsqueda tolerante: cómo funciona y sus límites
`buscar()` normaliza (minúsculas y sin tildes), separa en palabras, descarta "talla" y exige que **todas** las palabras calcen. Para cada palabra:
- Si es `s`, `m`, `l` o `xl`, compara exacto contra `p.talla`. Si no, la "l" calzaría con cualquier campo que tenga una ele.
- Si no, `variantesDeBusqueda()` arma las variantes: la palabra tal cual, sin la "s" final y sin el "es" final. A cada una que termine en `a` u `o` le agrega la otra terminación. Basta que una variante sea una de las palabras de los campos (`sku`, `nombre`, `categoria`, `color`), separados por espacios.

```ts
const campos = new Set(normalizar([p.sku, p.nombre, p.categoria, p.color].join(' ')).split(/\s+/));
// ...
variantesDeBusqueda(palabra).some((v) => campos.has(v))
```

Probé las funciones con los 7 productos:

| Texto | Variantes de la primera palabra | Resultado |
| --- | --- | --- |
| "polerones grises talla l" | polerones, polerone, poleron | `PLN-GRI-L` |
| "negra" | negra, negro | `POL-NEG-M`, `POL-NEG-L` |
| "canguro l" | canguro, cangura | `PLN-GRI-L` |
| "poleras" | poleras, polera, polero | las 4 poleras |
| "polerón" | poleron | los 3 polerones |

Variantes como "polerone" o "polero" no existen, pero no molestan: no son ninguna palabra del catálogo, así que no calzan con nada.

¿Por qué palabras completas y no pedazos? Con `campos.includes(v)`, la variante "polero" calzaba dentro de "poleron", y "poleras" traía los 7 productos. Comparar por prefijo tampoco sirve: "polero" es el comienzo de "poleron". Comparar la palabra entera es la regla más simple que separa poleras de polerones.

El costo: un pedazo de palabra ya no encuentra nada. "canguro" encuentra el Polerón canguro, pero "cang" no, y "POL-NEG-M" encuentra su producto, pero "POL" no. Para un modelo, que escribe palabras enteras, es un buen trato. Lo que esta búsqueda sigue sin entender son los sinónimos ("abrigado", "hoodie"): eso lo resuelve la búsqueda semántica con embeddings del módulo 5.

¿Por qué no dejar que el modelo "corrija" el texto antes de buscar? Porque igual lo hará distinto cada vez. Una búsqueda simple y predecible del lado del código es más fácil de probar (`test/buscar.spec.ts`) que un prompt.

### Errores típicos
- **El modelo dice "no tenemos" cuando sí hay.** Mira la `entrada` en `pasos`: casi siempre buscó con palabras que `buscar()` no entiende. Pruébalas directo con `GET /productos?q=...`.
- **Con el modelo real, el `uso` sale alto.** Revisa cuántas herramientas pidió y qué tan grande es cada resultado. Cada paso reenvía todo.
- **La respuesta sigue diciendo que no tiene acceso.** Reiniciaste con el `.env` viejo o estás llamando a `/asistente/preguntar`.

### Para leer más
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
