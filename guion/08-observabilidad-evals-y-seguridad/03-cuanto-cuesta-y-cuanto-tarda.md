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
5. **`ObservabilidadController`**: `GET /observabilidad/resumen?dias=7` (`dias` entre 1 y 90, por defecto 7), con la misma revisión de `x-staff-key`.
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
