# 9.6 El agente de postventa

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

**Objetivo:** armar el segundo agente (instrucciones, tres herramientas y memoria) y exponerlo en `POST /postventa/chat`.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.5, con `docker compose up -d`.
- `.env` con un proveedor real (`AI_PROVIDER`, `AI_MODEL` y su API key): con el mock la conversación no tiene sentido.
- Sin solicitudes ni avisos de tomas anteriores (comando en el README del módulo; solo antes de la primera toma, porque la 9.7 y la 9.8 siguen con la solicitud que se crea aquí) y la app levantada con `npm run start:dev`.
- Abiertos: `src/asistente/instrucciones.ts` y una terminal para `curl`.

## En pantalla
1. En `src/asistente/instrucciones.ts`: sacar las reglas de seguridad del módulo 8 a `export const REGLAS_DE_SEGURIDAD` y usarla al final de `INSTRUCCIONES_CHAT`.
2. Crear `src/postventa/postventa-chat.service.ts` con `INSTRUCCIONES_POSTVENTA`: pide número y correo si faltan, muestra solo lo que entrega `consultar_pedido`, usa `buscar_politicas` para explicar, usa `solicitar_postventa` sin prometer nada antes, y «tú no apruebas ni rechazas». Termina con `${REGLAS_DE_SEGURIDAD}`.
3. `responder()`: `llm.conversar` con las herramientas de postventa más las de documentos (`buscar_politicas`) y `maxPasos: 6`.
4. `chat()`: crea o continúa la conversación con `ConversacionesService`, guarda los mensajes nuevos y responde `conversacionId`, `respuesta`, `completa`, `pasos` y `uso`.
5. Crear `src/postventa/postventa.controller.ts` solo con `POST /postventa/chat`: `ZodValidationPipe`, `@UseGuards(ThrottlerGuard)` y `@UseFilters(LlmErrorFilter)`. (Los endpoints del equipo llegan en la 9.8).
6. En `postventa.module.ts`: importar `ConversacionesModule` y `DocumentosModule`, registrar el controlador y `PostventaChatService`.
7. Demo, en dos turnos:
   ```bash
   curl -X POST localhost:3000/postventa/chat -H 'content-type: application/json' \
     -d '{"pregunta":"Hola, quiero devolver la polera negra del pedido TM-1001"}'
   ```
   El agente pide el correo. Segundo turno con el `conversacionId` de la respuesta y `"pregunta":"Mi correo es ana@example.com"`: consulta el pedido, crea la solicitud y explica que queda pendiente, con las condiciones. Mostrar `pasos` en la respuesta.
8. Agregar a `test/postventa.spec.ts` el bloque `describe('POST /postventa/chat')` (2 tests con `MockLanguageModelV4`) y correr `npx vitest run test/postventa.spec.ts`: 14 tests en verde.

## Decir sí o sí
- Un agente por trabajo. Este tiene tres herramientas y ninguna para aprobar: lo que no está en su lista no lo puede hacer, se lo pida quien se lo pida. El test lo comprueba revisando la lista exacta de herramientas que recibe el modelo.
- Las reglas de seguridad del módulo 8 son las mismas para los dos agentes: por eso se sacaron a una constante.
- Reutiliza memoria, trazas, presupuesto y límite por IP sin escribir nada nuevo: es la ganancia de haber puesto todo detrás de `LlmService`.
- Esta demo se graba con un modelo real, porque el mock siempre llama a la primera herramienta. Los tests usan un modelo de prueba con respuestas fijas.
- El aviso «Recibimos tu solicitud» quedó encolado, pero todavía nadie lo procesa.

## Cierre
- `npx tsc --noEmit` sin errores y 14 tests en verde en `test/postventa.spec.ts`.
- «La solicitud quedó pendiente y el aviso está esperando en la cola. Vamos a mandarlo».
