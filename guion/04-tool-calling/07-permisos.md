# 4.7 Permisos

> Módulo 4 · Tool calling · 12 min · código: rama `modulo-04`

**Objetivo:** agregar `ajustar_stock` y entregársela al modelo solo cuando quien pregunta es del equipo de la tienda.

## Antes de grabar
- Estado de partida: lo que quedó en 4.6.
- `.env` con proveedor real (el mock nunca llama a `ajustar_stock`) y `STAFF_API_KEY` de al menos 16 caracteres, por ejemplo con `openssl rand -hex 16`.
- En la terminal de los `curl`: `export STAFF_API_KEY=<la misma del .env>`.
- `npm run start:dev` corriendo. **Ojo:** el stock vive en memoria y Nest reinicia al guardar un archivo, así que vuelve a 3. Hacer las tres demos seguidas, sin tocar código entre medio.
- Es harto código para 12 minutos: tener los bloques listos para pegar y explicarlos.

## En pantalla
1. `src/config/env.ts`: `STAFF_API_KEY` opcional, con `.refine` de mínimo 16 caracteres. Agregarla también a `.env.example`.
2. `src/common/acceso.service.ts`: `AccesoService.esEquipo(clave)`. Sin clave configurada o sin header, `false`. Compara con `timingSafeEqual` sobre el SHA-256 de las dos claves (así quedan del mismo largo). Registrarlo en `providers` de `AsistenteModule`.
3. `src/productos/productos.service.ts`:
   - `PRODUCTOS` pasa a `PRODUCTOS_INICIALES`, y cada instancia guarda su copia en `private readonly productos`. Reemplazar `PRODUCTOS` por `this.productos` en todos los métodos.
   - `ajustarStock(sku, cantidad, motivo)`: busca con `porSku`, lanza `BadRequestException` si el stock quedaría negativo y deja un log `Stock POL-NEG-M: +10 (motivo)`.
4. `productos.herramientas.ts`: `ajustar_stock` en `DEFINICIONES` (`sku`, `cantidad` entera distinta de 0 y entre -10.000 y 10.000, `motivo` de 3 a 200 caracteres sin espacios sobrantes) y `paraAiSdk({ puedeEscribir })`: si no puede escribir devuelve solo las de lectura; si puede, agrega `ajustar_stock`.
5. Controlador: `INSTRUCCIONES_EQUIPO` (confirmar SKU, cantidad y motivo antes de ajustar), inyectar `AccesoService`, leer `@Headers('x-staff-key')` y pasar `equipo` a las instrucciones y a `paraAiSdk({ puedeEscribir: equipo })`.
6. `productos.mcp.ts`: solo el comentario. MCP sigue siendo solo lectura; `ajustar_stock` llega a MCP en el módulo 7.
7. `npx tsc --noEmit` sin errores.
8. Demo sin clave:
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"Llegaron 10 unidades del SKU POL-NEG-M, súmalas al stock"}'
   ```
   El modelo dice que no puede; en los `pasos` no aparece `ajustar_stock`. `curl localhost:3000/productos/POL-NEG-M` sigue en `"stock": 3`.
9. Demo con clave:
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -H "x-staff-key: $STAFF_API_KEY" \
     -d '{"pregunta":"Llegaron 10 unidades del SKU POL-NEG-M, motivo: recepción de mercadería"}'
   ```
   Paso `ajustar_stock` con `ok: true`, log `Stock POL-NEG-M: +10 (…)` y `GET /productos/POL-NEG-M` en 13.
10. Demo de resta imposible, con clave: `"Resta 100 unidades del SKU POL-NEG-M por merma"`. Paso `ajustar_stock` con `ok: false` ("No se puede restar 100: POL-NEG-M tiene 13 unidades") y el stock sigue en 13.
    - Si el modelo revisa el stock primero y ni lo intenta, también está bien. La defensa del service se prueba con un test en 4.8.

## Decir sí o sí
- Los permisos se aplican antes de que el modelo vea las herramientas, nunca con una instrucción tipo "no uses ajustar_stock": un prompt se puede saltar, una herramienta que no está no. Aunque el modelo inventara el nombre, no hay ningún `execute` que correr.
- El service valida igual (por ejemplo, que el stock no quede negativo), porque es la última línea de defensa.
- El schema de la herramienta acota lo que el modelo puede pedir: un ajuste de 100.000 unidades o un motivo de mil caracteres no llegan ni al service. Lo que escribe un modelo se valida igual que lo que escribe un usuario.
- En la demo damos SKU, cantidad y motivo explícitos porque el chat todavía no tiene memoria: si el modelo pregunta "¿por qué motivo?", no hay cómo contestarle en la misma conversación (módulo 6).
- Hoy el ajuste se ejecuta apenas el modelo lo pide. En el módulo 8 va a esperar la aprobación de una persona.
- La clave compartida se queda para la API interna; en el módulo 7, MCP pasa a usuarios reales con OAuth, y recién ahí la escritura llega a MCP.

## Cierre
- Con clave el stock cambia; sin clave el modelo ni siquiera tiene la herramienta.
- "Probar todo esto a mano con un modelo real cuesta tokens y no siempre sale igual. En la siguiente lección lo dejamos en tests que no gastan nada."
