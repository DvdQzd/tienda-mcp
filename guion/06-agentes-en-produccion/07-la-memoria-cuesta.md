# 6.7 La memoria cuesta

> Módulo 6 · Agentes en producción · 8 min · código: rama `modulo-06`

**Objetivo:** dejar de reenviar en cada pregunta los resultados de herramientas de turnos anteriores.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.6.
- `docker compose up -d` y `npm run start:dev`.
- `.env` con `AI_PROVIDER=mock`, que aquí conviene: el mock llama a `buscar_productos` sin texto y trae el catálogo entero, así que la diferencia se nota mucho. Con un proveedor real también se ve, pero es menor.
- Abierto: `src/conversaciones/conversaciones.service.ts`.

## En pantalla
1. Sin compactar: en una conversación nueva, hacer dos preguntas ("¿Tienen polerones grises?" y "¿Y en talla L?") y anotar `uso.entrada` de la segunda respuesta.
2. En `conversaciones.service.ts`, agregar la constante `RESULTADO_OMITIDO` (`{ type: 'text', value: '(resultado de una consulta anterior, omitido para ahorrar tokens)' }`) y la función `compactar(mensaje)`: si el mensaje es `role: 'tool'`, cambia el `output` de cada parte `tool-result` por esa nota. El resto de los mensajes pasa igual.
3. En `historial()`, terminar con `.slice(inicio).map(compactar)`.
4. Repetir las dos preguntas en una conversación nueva: `uso.entrada` de la segunda baja.
5. Mostrar en `psql` que en la tabla `mensajes` sigue el resultado completo: se compacta al leer, no al guardar.
   ```bash
   docker compose exec db psql -U postgres tienda -c \
     "SELECT id, rol, length(contenido::text) FROM mensajes ORDER BY id"
   ```

## Decir sí o sí
- Cada pregunta paga de nuevo todo el historial que se envía. Un resultado grande de una herramienta se cobra en todas las preguntas que vienen después.
- La respuesta del asistente de ese turno ya resume lo importante, así que el resultado crudo de la herramienta sobra.
- Solo se compactan los turnos anteriores. Dentro del turno actual, el modelo ve los resultados completos.
- El precio: si el cliente pregunta por un detalle que estaba en el resultado pero no en la respuesta, el modelo tiene que volver a llamar a la herramienta.
- En la base queda todo; se compacta al leer. Para conversaciones largas, el siguiente paso es resumir el historial.

## Cierre
- `npm run build` compila y la segunda pregunta gasta menos tokens de entrada que antes. El test de la 6.9 revisa que viaje la nota y no el SKU del resultado anterior.
- "Ya sabemos cuánto gasta cada pregunta. En la siguiente le ponemos un tope al día."

## A fondo

### Cómo se cobra la memoria
Los proveedores cobran por tokens de entrada y de salida en cada llamada. Los tokens de entrada son todo lo que mandas: las instrucciones, la definición de las herramientas, el historial y la pregunta nueva. El proveedor no recuerda que ya vio ese historial: lo procesa y lo cobra de nuevo.

Dos multiplicadores se juntan:
- Entre turnos: cada pregunta nueva reenvía todo el historial de la ventana.
- Dentro de un turno: si el modelo da 3 pasos (llamar herramienta, recibir resultado, responder), son 3 llamadas al proveedor, y cada una manda el historial completo más lo nuevo del turno.

Un ejemplo con letras. Si `buscar_productos` devolvió un resultado de R tokens en el turno 1, sin compactar ese resultado se vuelve a pagar en cada paso de cada turno siguiente, mientras siga en la ventana de 20 mensajes. Con 5 turnos más de 2 pasos cada uno, son unas 10 veces R. Los resultados de herramientas suelen ser lo más pesado del historial, porque son JSON con listas de productos.

### Qué hace `compactar` exactamente
`compactar` recibe un `ModelMessage`. Si no es `role: 'tool'`, lo devuelve igual. Si lo es, recorre sus partes y, en cada `tool-result`, reemplaza el `output` por `RESULTADO_OMITIDO`, que es una salida válida de tipo `text`. El `toolCallId` y el `toolName` quedan intactos.

No borra el mensaje: si borrara el `tool`, quedaría una llamada sin resultado y el proveedor rechazaría la conversación. Tampoco toca el mensaje `assistant` con el texto final, que es justamente el resumen útil del turno.

Se aplica en `historial()`, al leer, y nunca en `agregar()`. Eso tiene dos efectos:
- Dentro del turno actual, el modelo ve los resultados completos, porque esos mensajes viven en `generateText` y no pasan por `historial()`.
- En la base queda todo. Puedes cambiar la estrategia mañana (resumir, guardar más, guardar menos) sin haber perdido datos.

### El costo de compactar
Si la respuesta del asistente no mencionó un dato, ese dato se perdió para el modelo. Ejemplo: el turno 1 encontró tres polerones y la respuesta solo nombró uno. En el turno 2, "¿y el azul?" obliga al modelo a llamar de nuevo a `buscar_productos`. Pagas una llamada a la herramienta y un resultado nuevo, pero solo cuando hace falta, y no en cada pregunta.

Hay otro costo más sutil: el cache de prompts. Algunos proveedores cobran menos por la parte inicial del prompt que se repite idéntica entre llamadas. Cuando la ventana se corre o un resultado pasa de completo a omitido, ese inicio cambia y el cache no sirve para esa parte. En este curso no se usa cache de prompts, así que no afecta. Si lo activas, mide antes de decidir.

### Alternativas
- `pruneMessages`, del AI SDK. Está en la versión instalada: recibe `messages` y opciones como `toolCalls: 'before-last-message'` o `reasoning`, y quita esas partes en vez de reemplazarlas. Es más agresivo: borra la llamada y el resultado, no solo el contenido. El curso usa `compactar` porque deja ver qué pasó y es fácil de leer.
- Resumir: cada N turnos, pedirle al modelo un resumen de la conversación y guardarlo como un mensaje. Ahorra más en conversaciones largas, pero cuesta una llamada extra y el resumen puede perder detalles.
- Ventana por tokens en vez de por mensajes: cortar cuando el historial pasa de cierto tamaño. Más preciso, pero hay que contar tokens con el tokenizador del proveedor.
- Memoria semántica: vectorizar los mensajes y recuperar solo los relevantes, como en el RAG del módulo 5. Útil para asistentes de largo plazo; para un chat de tienda es demasiado.

### Cómo medirlo bien
`uso.entrada` de la respuesta es la suma de los tokens de entrada de todos los pasos del turno. Con el mock, esos "tokens" son en realidad palabras del prompt serializado en JSON (`JSON.stringify(opciones.prompt).split(/\s+/)`). Sirve para ver la diferencia antes y después, no para estimar costos reales. Con un proveedor real, el número viene del proveedor.

La consulta `length(contenido::text)` en `psql` muestra el tamaño del JSON guardado en caracteres. Es una buena pista de qué mensajes pesan más, aunque caracteres y tokens no son lo mismo.

### Errores típicos
- `uso.entrada` no baja: revisa que `historial()` termine en `.map(compactar)` y que estés probando con una conversación nueva. Las conversaciones viejas también se compactan al leer, pero el primer turno de una conversación no tiene nada que compactar.
- El modelo responde "el resultado fue omitido": lo leyó literal. Si pasa seguido, ajusta el texto de la nota o las instrucciones para que vuelva a consultar.
- El test de la 6.9 encuentra `PLN-GRI-XL` en el prompt: el resultado viejo viajó completo. La compactación no se está aplicando.

### Para leer más
- https://ai-sdk.dev/docs/foundations/prompts
- https://ai-sdk.dev/docs/reference/ai-sdk-core/generate-text
