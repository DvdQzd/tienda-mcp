# 8.3 Cuánto cuesta y cuánto tarda

> Módulo 8 · Observabilidad, evals y seguridad · 8 min · código: rama `modulo-08`

**Objetivo:** calcular el costo de cada llamada con el precio del `.env` y armar `GET /observabilidad/resumen`.

## Antes de grabar
- Código como quedó en 8.2. `docker compose up -d`, servidor con `npm run start:dev`.
- `.env` con `AI_PROVIDER=mock` y `STAFF_API_KEY`; `export STAFF_API_KEY=...` en la terminal de `curl`.
- La página de precios de tu proveedor abierta en el navegador (para copiar el precio de `AI_MODEL`).
- Unas cuantas llamadas hechas a `/asistente/chat` y `/asistente/preguntar`, para que el resumen tenga datos.

## En pantalla
1. **`src/config/env.ts`**: el helper `opcional()` (una variable vacía en el `.env` cuenta como no definida), `PRESUPUESTO_TOKENS_DIARIO` pasa a usarlo, y se agregan `PRECIO_ENTRADA_USD_MILLON` y `PRECIO_SALIDA_USD_MILLON`, números `>= 0` y opcionales.
2. **`.env.example`** y `.env`: las dos variables con su comentario. Con el mock da lo mismo el valor; poner por ejemplo `1` y `5` para ver números.
3. **`TrazasService.costo(entrada, salida)`**: `(entrada × precioEntrada + salida × precioSalida) / 1.000.000`, o `null` si falta alguno de los dos precios. `registrar()` lo usa al insertar.
4. **`TrazasService.resumen(dias)`**: agrupa por `operacion`, `origen` y `modelo` con llamadas, errores, cortadas, tokens, `costo_usd` y `percentile_cont` para `p50_ms` y `p95_ms`. Una segunda consulta con `unnest(herramientas)` cuenta las herramientas más usadas. Al final, un total con llamadas, errores y costo.
5. **`ObservabilidadController`**: `GET /observabilidad/resumen?dias=7` (`dias` entre 1 y 90, por defecto 7, también con `?dias=` vacío), con la misma revisión de `x-staff-key`.
6. Reiniciar el servidor (para que lea el `.env`), hacer un par de preguntas y pedir el resumen:
   ```bash
   curl -s "localhost:3000/observabilidad/resumen?dias=7" -H "x-staff-key: $STAFF_API_KEY"
   ```
   Esperado: `total` con `llamadas`, `errores` y `costo_usd`; `grupos` con una fila por operación y origen (por ejemplo `conversar` / `POST /asistente/chat`) con `p50_ms` y `p95_ms`; y `herramientas` con `buscar_productos` y sus `veces`. Las filas de 8.2 siguen con costo `null`: el costo se calcula al guardar.
7. Sin la clave:
   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' localhost:3000/observabilidad/resumen
   ```
   Esperado: `403`.

## Decir sí o sí
- El precio se copia de la página del proveedor y cambia con el tiempo: por eso es configuración y no código. Si cambias de `AI_MODEL`, cambia también el precio.
- Sin precio, el costo queda vacío, que es mejor que un número inventado.
- El costo se calcula al guardar cada traza: si mañana cambias el precio, las trazas viejas conservan lo que costaron en su momento.
- Hay que mirar el p95 y no el promedio: los usuarios sufren las respuestas lentas, no la media.
- Solo cuentan las llamadas al modelo de lenguaje: los embeddings no pasan por `LlmService` y no aparecen aquí.

## Cierre
- `npx tsc --noEmit` sin errores y el resumen con costo distinto de `null` para las llamadas nuevas.
- Ojo con algo que ya está pasando: la `vista_previa` guarda lo que escribió el cliente tal cual. En la siguiente lección tapamos los datos personales.

## A fondo

### La fórmula con números reales
Los proveedores cobran por token y publican el precio por millón de tokens, distinto para entrada (lo que mandas) y salida (lo que genera el modelo). `TrazasService.costo()` hace exactamente eso:

```ts
return (entrada * precioEntrada + salida * precioSalida) / 1_000_000;
```

Ejemplo con los precios de los tests (`PRECIO_ENTRADA_USD_MILLON=1`, `PRECIO_SALIDA_USD_MILLON=5`): un chat que consumió 1.800 tokens de entrada y 150 de salida cuesta `(1800 × 1 + 150 × 5) / 1.000.000` = `2550 / 1.000.000` = 0,00255 dólares. Mil conversaciones así son 2,55 dólares.

La columna es `numeric(12, 6)`: guarda hasta 6 decimales, o sea, millonésimas de dólar. El caso del test (`20 × 1 + 10 × 5` = 70 millonésimas, 0,00007 dólares) cabe justo. Una llamada que cueste menos de media millonésima se redondea a 0.

### Qué tokens entran en la cuenta
- `generar` y `extraer` usan `resultado.usage` de cada llamada; `extraer` suma los intentos (el que falló también se pagó).
- `conversar` usa `resultado.usage`, que en AI SDK 7 es la suma de todos los pasos del loop. Cada paso vuelve a mandar al modelo la conversación completa, las instrucciones, las definiciones de herramientas y los resultados anteriores. Por eso un chat de 3 pasos gasta mucho más que 3 veces la pregunta: la entrada crece en cada paso.
- `transmitir` usa el `usage` que recibe `onEnd`, también la suma de todos los pasos. Si el stream se corta, la traza queda con 0 tokens (ver 8.2).

Es una estimación. `LanguageModelUsage` del AI SDK 7 trae el desglose: `inputTokenDetails.cacheReadTokens` y `cacheWriteTokens` (prompt caching, que los proveedores cobran a otro precio) y `outputTokenDetails.reasoningTokens` (razonamiento, incluido dentro de `outputTokens`). El proyecto usa solo los totales con un precio plano, así que con caché activa el costo real puede ser menor que el calculado.

### El precio en el `.env` y por qué `null`
```ts
const opcional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());
```

Sin el `preprocess`, `PRECIO_ENTRADA_USD_MILLON=` (vacío) llegaría como `''`, y `z.coerce.number()` lo convertiría en `0`. Tendrías un costo de 0 que parece real. Con el helper, vacío es `undefined`, y `costo()` devuelve `null` si falta cualquiera de los dos precios. `null` significa "no sabemos"; `0` significaría "fue gratis".

El costo se calcula al insertar y queda fijo. Si mañana cambias el precio, las filas viejas no se recalculan. Es lo correcto para saber cuánto costó cada mes, y es la razón de que las filas de 8.2 queden en `null` para siempre.

### `?dias=` vacío
La query del controlador tiene el mismo problema que el `.env`. `?dias=` vacío llega como `''`, `z.coerce.number()` lo convierte en 0 y `min(1)` respondería 400. Por eso `dias` y `limite` usan `vacioEsNoEnviado`, el helper del pipe (2.4). Hace lo mismo que `opcional()`, pero sin agregar `.optional()`: aquí el valor por defecto lo pone `.default(7)` (`.default(50)` en `limite`).

```ts
const resumenSchema = z.object({ dias: vacioEsNoEnviado(z.coerce.number().int().min(1).max(90).default(7)) });
```

### Percentiles: p50 y p95
El percentil 95 (p95) es el valor bajo el cual queda el 95% de las mediciones. El p50 es la mediana: la mitad tarda menos, la mitad tarda más.

Ejemplo con cinco duraciones: 100, 200, 300, 400 y 5.000 ms.
- Promedio: 1.200 ms. No describe a nadie: cuatro tardaron 400 o menos y uno tardó 5 segundos.
- p50: 300 ms.
- p95: `percentile_cont(0.95)` busca la posición `0,95 × (5 − 1) = 3,8` en la lista ordenada (contando desde 0) e interpola entre 400 y 5.000: `400 + 0,8 × 4600` = 4.080 ms.

`percentile_cont` interpola entre valores vecinos y devuelve `double precision`; el `::int` lo redondea. Su hermano `percentile_disc` devuelve siempre un valor que existe en los datos. Ambos son "ordered-set aggregates", por eso la sintaxis `WITHIN GROUP (ORDER BY duracion_ms)`.

Por qué el p95 y no el promedio: un asistente con LLM tiene una cola larga (un paso extra de herramientas, un reintento, un proveedor lento). Esa cola es la que hace que la gente cierre la pestaña. Ojo con pocos datos: con 5 llamadas, el p95 es casi el máximo y una sola llamada lenta lo mueve todo.

### La consulta del resumen, pieza por pieza
- `WHERE creado > now() - make_interval(days => $1)`: ventana móvil de N días hacia atrás desde ahora, no días calendario. El índice `trazas_llm_creado` sirve para este filtro.
- `count(*) FILTER (WHERE resultado = 'error')`: cuenta solo las filas que cumplen la condición, dentro del mismo `GROUP BY`. Evita escribir un `CASE` por cada contador.
- `GROUP BY operacion, origen, modelo`: si cambias de `AI_MODEL`, el modelo nuevo aparece en filas aparte y puedes comparar latencia y costo.
- `ORDER BY costo_usd DESC NULLS LAST`: lo más caro arriba y los grupos sin precio al final.
- `FROM trazas_llm, unnest(herramientas) AS herramienta`: `unnest` convierte el arreglo `text[]` en una fila por elemento. Una traza con `{buscar_productos, consultar_stock}` produce dos filas. Si la misma herramienta se usó dos veces en una traza, cuenta dos.

El `total` se suma en TypeScript a partir de los grupos. Un grupo con `costo_usd` en `null` no suma, y si ningún grupo tiene costo, el total también queda `null`.

### Errores típicos
- **`costo_usd` sigue en `null`**: no reiniciaste el servidor después de editar el `.env`, falta uno de los dos precios, o estás mirando trazas creadas antes del cambio.
- **`400` en `/observabilidad/resumen?dias=0`**: el schema exige `dias` entre 1 y 90.
- **`p95_ms` igual al `p50_ms`**: hay una sola llamada en ese grupo. No es un bug, faltan datos.
- **Costo muy distinto a la factura del proveedor**: precio desactualizado, caché de prompts, o llamadas que no pasan por `LlmService` (embeddings).

### Para leer más
- https://www.postgresql.org/docs/current/functions-aggregate.html
