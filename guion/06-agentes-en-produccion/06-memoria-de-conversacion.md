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
