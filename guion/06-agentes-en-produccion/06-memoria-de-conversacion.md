# 6.6 Memoria de conversación

> Módulo 6 · Agentes en producción · 12 min · código: rama `modulo-06`

**Objetivo:** guardar la conversación en Postgres y mandársela al modelo en cada pregunta.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.5.
- `docker compose up -d` (Postgres y Redis).
- `.env` con un proveedor real para que se note que entiende "¿y en talla L?". Con `mock` la demo igual sirve: se muestra lo guardado en la tabla `mensajes`.
- Las dos entidades (paso 2) pueden ir ya escritas y pegarse: solo se explica la columna `contenido`.
- Abiertos: `src/llm/llm.service.ts` y `src/asistente/asistente.controller.ts`.

## En pantalla
1. Crear la migración `src/database/migrations/1764540000003-conversaciones-y-uso.ts`:
   - `conversaciones` (`id uuid` con `gen_random_uuid()` y `creada_en`).
   - `mensajes` (`id serial`, `conversacion_id` con `ON DELETE CASCADE`, `rol varchar(20)`, `contenido jsonb` y `creado_en`), más el índice `(conversacion_id, id)`.
   - La misma migración crea `uso_diario`, que se usa en la 6.8.
2. Crear las entidades `src/conversaciones/conversacion.entity.ts` y `mensaje.entity.ts`. Registrarlas en `src/database/opciones.ts` junto con la migración nueva.
3. Crear `src/conversaciones/conversaciones.service.ts`:
   - `crear()` devuelve el uuid y `existe(id)` revisa si está.
   - `historial(id, ventana = 20)`: si no existe, `NotFoundException`. Lee los últimos 20 mensajes (`id DESC`), los da vuelta y corta en el primer mensaje del usuario (`enOrden.slice(inicio)`).
   - `agregar(id, mensajes)` guarda cada mensaje con su `rol` y el objeto completo en `contenido`.
4. `ConversacionesModule` (exporta el service) y agregarlo a los `imports` de `AsistenteModule`.
5. `llm.service.ts`: en `Conversacion`, `pregunta` pasa a ser opcional y se agrega `mensajes?: ModelMessage[]`. En `generateText`, `prompt: pregunta` cambia a `messages: mensajes ?? [{ role: 'user', content: pregunta ?? '' }]`. `RespuestaConHerramientas` suma `mensajesNuevos` y se devuelve `resultado.steps.flatMap((paso) => paso.response.messages)`.
6. `asistente.controller.ts`, método `chat`:
   - `chatSchema = preguntaSchema.extend({ conversacionId: z.uuid().optional() })`.
   - Si no viene id, se crea la conversación. Si viene, se lee el `historial`.
   - `conversar({ mensajes: [...historial, mensajeUsuario], ... })`.
   - Después, `agregar(id, [mensajeUsuario, ...resultado.mensajesNuevos])`.
   - La respuesta suma `conversacionId`.
7. Tareas: en `tareas.service.ts`, `ResultadoTarea = Omit<RespuestaConHerramientas, 'mensajesNuevos'>`. En `procesador-tareas.ts`, `const { mensajesNuevos: _, ...resultado } = await this.llm.conversar(...)`. Las tareas no tienen memoria y no hay para qué guardar esos mensajes en Redis.
8. Demo (al reiniciar, la app aplica la migración sola):
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -d '{"pregunta":"¿Tienen polerones grises?"}'
   # copiar el conversacionId de la respuesta
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Y en talla L?","conversacionId":"<id>"}'
   docker compose exec db psql -U postgres tienda -c \
     "SELECT id, rol, left(contenido::text, 90) FROM mensajes ORDER BY id"
   ```
   Se ve la secuencia `user`, `assistant` (llamada a herramienta), `tool` (resultado), `assistant` (texto), y de nuevo `user`.

## Decir sí o sí
- El modelo no recuerda nada: la memoria es lo que tú le mandas en cada llamada.
- Se guarda todo lo que pasó, incluidas las llamadas a herramientas y sus resultados. Va en `jsonb` porque la forma la define el AI SDK. La base no la valida, así que se trata como un dato opaco.
- En el AI SDK 7, cada paso trae sus propios mensajes (`steps[].response.messages`). Juntarlos da todo lo nuevo de esta llamada.
- Se mandan los últimos 20 mensajes, y la ventana empieza siempre en un mensaje del usuario. Si se corta entre una llamada a herramienta y su resultado, el proveedor rechaza la conversación.
- Un `conversacionId` que no existe responde 404. Sin id, empieza una conversación nueva.

## Cierre
- `npm run build` compila. La segunda pregunta responde con el contexto de la primera, y en `mensajes` quedan los dos turnos.
- "Funciona, pero la segunda pregunta le mandó al modelo, otra vez, el resultado completo de la búsqueda anterior. En la siguiente vemos cuánto cuesta eso."

## A fondo

### El modelo no tiene memoria: qué viaja en cada llamada
Las APIs de los modelos no guardan estado entre llamadas. Cada `generateText` manda todo lo que el modelo necesita: las instrucciones (el system prompt, que aquí va en `instructions`), la definición de las herramientas y la lista de mensajes. Lo que no va en esa lista, el modelo no lo sabe.

En el AI SDK, esa lista es un arreglo de `ModelMessage`. Cada mensaje tiene un `role`:
- `user`: lo que escribió la persona.
- `assistant`: lo que respondió el modelo. Puede traer texto, llamadas a herramientas o ambas cosas.
- `tool`: los resultados de las herramientas que pidió el modelo.

Un turno de "¿Tienen polerones grises?" queda guardado más o menos así (abreviado):

```json
{ "role": "user", "content": "¿Tienen polerones grises?" }
{ "role": "assistant", "content": [{ "type": "tool-call", "toolCallId": "c1", "toolName": "buscar_productos", "input": { "texto": "polerón gris" } }] }
{ "role": "tool", "content": [{ "type": "tool-result", "toolCallId": "c1", "toolName": "buscar_productos", "output": { "type": "json", "value": [ ... ] } }] }
{ "role": "assistant", "content": [{ "type": "text", "text": "Tenemos el polerón canguro gris." }] }
```

El `toolCallId` une cada llamada con su resultado. Los proveedores lo exigen: una llamada sin resultado, o un resultado sin llamada, hace que la API rechace la conversación con un error 400.

### De dónde sale `mensajesNuevos`
En el AI SDK 7, cada paso de `generateText` trae en `steps[i].response.messages` solo los mensajes que produjo ese paso: el `assistant` con las llamadas y el `tool` con los resultados, o el `assistant` con el texto final. Lo confirmé en el código de `generateText`: cada paso arma sus mensajes a partir de su propio contenido. Juntarlos con `flatMap` da todo lo nuevo del turno, en orden. Antes va el `mensajeUsuario`, que el controlador agrega a mano porque no lo produjo el modelo.

### El esquema en Postgres
- `conversaciones` solo tiene `id` (uuid) y `creada_en`. Es el "contenedor".
- `mensajes` tiene un `id serial`, la llave a la conversación con `ON DELETE CASCADE` (borrar la conversación borra sus mensajes), el `rol` y el `contenido` en `jsonb`.

El orden lo da el `id serial`, no `creado_en`. `agregar()` guarda todos los mensajes de un turno con un solo `save()` sobre un arreglo. TypeORM lo ejecuta dentro de una transacción y con un `INSERT` de varias filas, así que los ids salen en el orden del arreglo. Dos mensajes del mismo turno pueden tener el mismo `creado_en`, pero nunca el mismo `id`.

El índice `(conversacion_id, id)` existe para la consulta de `historial()`: filtra por una conversación y ordena por `id` descendente con `LIMIT 20`. Postgres puede recorrer ese índice al revés y detenerse en la fila 20, sin leer el resto de la conversación.

### Por qué `jsonb` y no columnas
La forma del mensaje la define el AI SDK y cambia entre versiones (partes de texto, llamadas, resultados, razonamiento, aprobaciones). Normalizarla en columnas obliga a migrar cada vez que el SDK agrega un tipo de parte. Con `jsonb` se guarda el objeto tal cual y se devuelve tal cual. `jsonb` guarda una versión binaria ya parseada, más rápida de consultar que `json`.

El costo: Postgres no valida nada. Si mañana el SDK cambia el formato, los mensajes viejos pueden no calzar. Por eso el código lo trata como dato opaco y hace `as unknown as ModelMessage` sin revisar. Una mejora posible es validarlo al leer con `modelMessageSchema`, que el AI SDK exporta. No está en el curso.

### `historial()` paso a paso
Una conversación con 23 mensajes (ids 1 a 23):
1. `find` con `order: { id: 'DESC' }` y `take: 20` trae los ids 23 a 4.
2. `reverse()` los deja del 4 al 23.
3. Supongamos que el 4 es un `tool` y el 5 un `assistant` con texto. El primer `user` es el 6. `slice(inicio)` corta desde ahí y se envían los mensajes 6 a 23.

Así nunca viaja un resultado de herramienta sin la llamada que lo pidió. Con `maxPasos: 5`, un turno tiene como mucho unos 11 mensajes, así que en una ventana de 20 siempre hay al menos un `user`.

Sobre el SQL: el `where: { conversacion: { id } }` es un where anidado sobre una relación. Leyendo el código de TypeORM 1.1, eso agrega un `JOIN` a `conversaciones`. No lo verifiqué con logs. Si quieres ver la consulta exacta, activa `logging: ['query']` en las opciones de la base.

### Lo que este diseño no cubre
- Solo se guarda si el turno termina bien. Si el modelo falla o el presupuesto está agotado, la pregunta no queda en `mensajes`. La siguiente pregunta llega sin ella.
- Dos requests al mismo tiempo sobre la misma conversación leen el mismo historial y guardan sus turnos intercalados. Para un chat de una persona es raro. Si importa, hay que serializar por conversación.
- El `conversacionId` es la única llave: quien lo tiene puede seguir la conversación. Mismo criterio que el id de las tareas.

### Errores típicos
- `404 No existe la conversación …`: el id no está en la tabla, por ejemplo porque los tests hacen `TRUNCATE` o porque es de otra base.
- `400` de la validación: `conversacionId` no es un uuid válido para `z.uuid()`.
- Un 400 del proveedor que habla de llamadas a herramientas sin resultado: la ventana quedó cortada entre una llamada y su resultado. Revisa que el corte empiece en un `user`.
- El modelo "se acuerda" de cosas de otra conversación: estás mandando el `conversacionId` equivocado desde el cliente.

### Para leer más
- https://ai-sdk.dev/docs/reference/ai-sdk-core/generate-text
- https://www.postgresql.org/docs/current/datatype-json.html
