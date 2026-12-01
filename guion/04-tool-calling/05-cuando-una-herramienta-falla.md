# 4.5 Cuando una herramienta falla

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

**Objetivo:** ver que un error dentro de una herramienta vuelve al modelo como resultado, y que el modelo lo usa para corregir.

## Antes de grabar
- Estado de partida: lo que quedó en 4.4 (esta lección no escribe código).
- `.env` con proveedor real: el mock siempre llama a `buscar_productos` y nunca se equivoca de SKU.
- `npm run start:dev` corriendo, con la terminal del servidor visible (ahí salen los logs `tool … ok/falló`).
- Abiertos: `src/productos/productos.herramientas.ts`, `src/productos/productos.service.ts` (`porSku`) y `src/productos/productos.mcp.ts` (`consultarStock`).

## En pantalla
1. Provocar el error con un SKU que no existe:
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Cuánto stock queda del SKU POL-NEGRO-M?"}'
   ```
2. Leer los `pasos`: primero `consultar_stock` con `POL-NEGRO-M` y `"ok": false`; después el modelo busca (por ejemplo `buscar_productos` con "polera negro" o `consultar_stock` con `POL-NEG-M`) y responde que quedan 3. En la terminal: `tool consultar_stock falló` y luego `… ok`.
   - Si el modelo no corrige y solo dice que el SKU no existe, también sirve: leyó el error. Se puede repetir la toma.
3. El camino del error en el código:
   - `porSku()` lanza `NotFoundException('No existe el SKU POL-NEGRO-M')`.
   - El `execute` de `consultar_stock` no tiene `try/catch`; el comentario explica por qué.
   - El AI SDK atrapa el error, lo registra como `tool-error` en el paso y le manda al modelo el mensaje del error. En `conversar()` eso queda como `ok: false`.
4. Contraste con MCP: en `productos.mcp.ts`, `consultarStock` atrapa la `NotFoundException` a mano y devuelve `isError: true`. Con el AI SDK no hace falta.

## Decir sí o sí
- No hace falta capturar el error en cada herramienta: el AI SDK lo convierte en un resultado que el modelo puede leer. Lo mismo si el modelo manda una entrada que no cumple el schema: `execute` ni se llama y el error de validación vuelve al modelo.
- Por eso los mensajes de error de tus services tienen que ser claros: ahora los lee una IA. "No existe el SKU POL-NEGRO-M" le sirve; "Error 500" no.
- Y por lo mismo, un mensaje de error no debe llevar datos internos: lo lee el modelo y puede terminar en la respuesta al usuario.
- La línea "si una herramienta falla, revisa lo que enviaste y corrige" de las instrucciones empuja al modelo a reintentar en vez de rendirse. Cada reintento es un paso más.

## Cierre
- Los `pasos` muestran un `ok: false` seguido de un `ok: true`, y la respuesta trae el stock correcto (3).
- "Corregir cuesta pasos. ¿Qué pasa si el modelo nunca termina? Eso es la siguiente lección: límites."
