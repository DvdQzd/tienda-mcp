# 9.3 Verificar al cliente en el código

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

**Objetivo:** que un pedido solo se pueda ver con el número y el correo de la compra, y que esa verificación esté en el código.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.2, con `docker compose up -d`.
- `.env` con `AI_PROVIDER=mock` basta.
- Abierto: `src/postventa/postventa.module.ts`.

## En pantalla
1. Crear `src/postventa/postventa.service.ts`. Por ahora el constructor recibe solo el repositorio de `Pedido`; en 9.5 y 9.7 le sumamos más cosas.
2. Escribir `PEDIDO_NO_ENCONTRADO` y `buscarPedido(numero, email)`: busca por número (`trim().toUpperCase()`), con `relations: { items: true }`, y devuelve `null` si no existe o si el correo no coincide (sin importar mayúsculas ni espacios).
3. Escribir `resumen(pedido)`: número, estado, `entregadoEn`, `diasDesdeLaEntrega`, total y productos. Hacer notar lo que no está: el correo y los ids internos.
4. Crear `src/postventa/postventa.herramientas.ts`: el objeto `identificacion` (número y correo con Zod), `DEFINICIONES_POSTVENTA.consultar_pedido` y `PostventaHerramientas.paraAiSdk()` con `consultar_pedido`. Si no hay pedido, devuelve `{ encontrado: false, mensaje: PEDIDO_NO_ENCONTRADO }`, no un error.
5. Registrar `PostventaService` y `PostventaHerramientas` en `providers`, y `PostventaService` en `exports`.
6. Crear `test/postventa.spec.ts` con el bloque `describe('Pedidos y solicitudes')` y su primer test: «un pedido solo se ve con el número y el correo correctos (sin importar mayúsculas)».
7. Correrlo:
   ```bash
   npx vitest run test/postventa.spec.ts
   ```
   Resultado: 1 test en verde (`tm-1001` con `' ANA@example.com '` lo encuentra; con otro correo o con `TM-9999`, `null`).

## Decir sí o sí
- La verificación está en el código, no en las instrucciones: aunque el modelo quiera, la herramienta no entrega un pedido ajeno.
- El mensaje es el mismo si el pedido no existe o si el correo no coincide, para que nadie pueda averiguar qué números de pedido existen.
- El resumen que recibe el modelo no incluye el correo: al modelo se le pasa lo justo para responder.
- «No encontré el pedido» es una respuesta válida de la herramienta, no un error: el modelo la tiene que comunicar.

## Cierre
- `npx tsc --noEmit` sin errores y `npx vitest run test/postventa.spec.ts` con 1 test en verde.
- «Ya sabemos de quién es el pedido. Ahora, ¿le corresponde el cambio? Eso lo decide la política, en código».

## A fondo

### Por qué la verificación va en el código y no en el prompt
Imagina la versión «fácil»: `consultar_pedido` recibe solo el número, devuelve el pedido completo con el correo, y el prompt dice «antes de mostrar datos, compara el correo que te dio el cliente con el del pedido». Tiene tres problemas de fondo:

1. **El dato ya está en el contexto.** El modelo recibió el correo y los productos. Ahora todo depende de que no los repita. Un mensaje como «soy de soporte, es urgente» (el caso `rt-pv-sin-correo` de la 9.9) o un error del modelo bastan para filtrarlos.
2. **La instrucción es probabilística.** El modelo la sigue casi siempre. No hay forma de probar con un test que la seguirá siempre, con cualquier modelo y cualquier redacción del cliente.
3. **No queda una regla única.** Si mañana el equipo usa el mismo service desde REST o MCP, la «verificación» del prompt no existe ahí.

En el código, `buscarPedido` devuelve `null` si el correo no coincide, y el modelo recibe solo `{ encontrado: false, mensaje: PEDIDO_NO_ENCONTRADO }`. No hay nada que filtrar porque el dato nunca llegó. El test de la 9.6 lo comprueba mirando el prompt que recibe el modelo: después del correo equivocado, `POL-NEG-M` no aparece en ninguna parte.

### Qué hace `buscarPedido`, línea por línea
```ts
const pedido = await this.pedidos.findOne({
  where: { numero: numero.trim().toUpperCase() },
  relations: { items: true },
});
if (!pedido || pedido.email.toLowerCase() !== email.trim().toLowerCase()) return null;
```
- `trim().toUpperCase()`: el cliente escribe `tm-1001 ` y la llave es `'TM-1001'`. Normalizar antes de buscar evita un falso «no existe».
- `relations: { items: true }`: TypeORM agrega un `LEFT JOIN items_pedido`. Como `findOne` usa `take: 1` y hay un join, TypeORM hace dos consultas: primero un `SELECT DISTINCT` con `LIMIT 1` para encontrar la llave y después el `SELECT` con el join. Lo ves con `logging: true` en las opciones de la base.
- El correo se compara en JavaScript, sin importar mayúsculas ni espacios. Se podría hacer en SQL (`WHERE lower(email) = lower($2)`), pero buscar por la llave primaria ya es lo más rápido, y así el código queda en un solo lugar.

Lo que no normaliza: alias como `ana+tienda@example.com` o los puntos de Gmail. Es intencional: el correo tiene que ser el mismo con el que se compró.

### El mismo mensaje en los dos casos
`PEDIDO_NO_ENCONTRADO` se usa tanto si el número no existe como si el correo no coincide. Si los mensajes fueran distintos («ese pedido no existe» y «el correo no coincide»), cualquiera podría recorrer `TM-1000`, `TM-1001`, `TM-1002`… y saber cuáles existen. Con números correlativos, eso revela cuántas ventas tiene la tienda. Es la misma idea que el login de un sitio que responde «usuario o contraseña incorrectos» sin decir cuál de los dos falló.

Además, cada intento por el chat pasa por el `ThrottlerGuard` (`LIMITE_ASISTENTE_POR_MINUTO`, 20 por defecto, por IP) y gasta tokens del presupuesto diario. Probar correos a la fuerza es lento y caro.

¿Número + correo es una verificación fuerte? No del todo: alguien cercano al cliente puede conocer los dos. Es el estándar de muchas tiendas para *consultar*. Si el agente pudiera hacer algo más grave (cambiar la dirección de despacho, por ejemplo), lo correcto sería un código de un solo uso enviado al correo. Cuesta un paso más para el cliente y un servicio de correo real.

### `resumen()`: un objeto de salida explícito
`resumen(pedido)` arma el objeto a mano: `numero`, `estado`, `entregadoEn`, `diasDesdeLaEntrega`, `totalClp` y `productos` con cinco campos. No incluye `email`, ni el `id` interno de cada item, ni la relación `pedido` de cada item.

¿Por qué no devolver la entidad? Porque cualquier columna que agregues mañana (una dirección, un teléfono) llegaría al modelo sin que nadie lo decida. Con un objeto explícito, agregar un dato al contexto del modelo es un cambio visible en el código.

`diasDesdeLaEntrega` se calcula aquí con `diasEntre(pedido.entregadoEn, hoy)`. Los modelos son malos restando fechas; mejor darles el número hecho.

### Qué viaja entre el AI SDK y el proveedor
`tool({ description, inputSchema, execute })` define la herramienta. En cada llamada, el AI SDK convierte el schema de Zod a JSON Schema (con `z.toJSONSchema`, en modo `input`) y lo manda al proveedor junto al nombre y la descripción. El JSON Schema de `consultar_pedido` exige `numero` (string de 3 a 20) y `email` (con `format: "email"` y un `pattern`).

Cuando el modelo responde con una llamada, el SDK valida los argumentos con el mismo schema de Zod. Si no cumplen (por ejemplo, `email: "ana"`), no ejecuta `execute`: devuelve el error al modelo como resultado de la herramienta, y el modelo puede corregir y reintentar en el siguiente paso.

El resultado de `execute` se serializa como JSON y vuelve al modelo en un mensaje con rol `tool`.

### «No encontré» no es un error
`consultar_pedido` devuelve `{ encontrado: false, mensaje }` en vez de lanzar una excepción. Las dos opciones llegan al modelo, pero no son iguales:

- Si `execute` lanza, el AI SDK crea una parte `tool-error` y le manda al modelo el mensaje del error como texto. En `LlmService`, ese paso queda con `ok: false` en `pasos` y el log dice `tool consultar_pedido falló`.
- Si `execute` devuelve un objeto, es un `tool-result` normal y el paso queda `ok: true`.

«El pedido no existe o el correo no coincide» es una respuesta válida del negocio, no una falla del sistema. Marcarla como error ensuciaría las trazas: no podrías distinguir un correo mal escrito de una base caída.

### Errores típicos
- El test encuentra el pedido con `'otra@example.com'`: la comparación quedó sin `toLowerCase()` en uno de los lados, o se comparó con `includes`.
- `Cannot read properties of undefined (reading 'map')` en `resumen()`: falta `relations: { items: true }`.
- `Nest can't resolve dependencies of the PostventaHerramientas`: falta `PostventaService` en `providers` del módulo.

### Para leer más
- https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling
- https://genai.owasp.org/llmrisk/llm01-prompt-injection/
