# 8.4 Datos personales fuera de las trazas

> Módulo 8 · Observabilidad, evals y seguridad · 6 min · código: rama `modulo-08`

**Objetivo:** tapar correos, RUT, celulares y tarjetas antes de guardar texto en las trazas.

## Antes de grabar
- Código como quedó en 8.3. `docker compose up -d`, servidor con `npm run start:dev`.
- `.env` con `AI_PROVIDER=mock` y `STAFF_API_KEY`; `export STAFF_API_KEY=...` en la terminal de `curl`.
- Archivo abierto: `src/observabilidad/redactar.ts`.

## En pantalla
1. Primero el problema: una pregunta con datos personales y su traza.
   ```bash
   curl -si -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"Soy ana.perez@gmail.com, RUT 12.345.678-K, cel +56 9 8765 4321. ¿Tienen polerones?"}' | grep -i x-request-id
   curl -s "localhost:3000/observabilidad/llamadas?requestId=<id>" -H "x-staff-key: $STAFF_API_KEY"
   ```
   Esperado: el correo, el RUT y el celular en `vista_previa`, tal cual.
2. **`redactar.ts`**: la lista `PATRONES`, cada uno con su reemplazo, en este orden:
   - `[email]`.
   - `[tarjeta]`: 13 a 19 dígitos con o sin espacios o guiones. Va antes que el teléfono para que una tarjeta no quede a medias.
   - `[rut]`: `12.345.678-9`, `12345678-9`, `9.876.543-K`.
   - `[telefono]`: celular chileno, con o sin `+56` y con o sin espacios: `+56 9 1234 5678`, `+56912345678`, `56912345678`, `9 1234 5678` o `912345678`. El patrón no usa `\b` delante del 9 (en `+56912345678` no hay límite de palabra entre el 6 y el 9): en su lugar, `(?<![\w+])` al inicio y `(?!\d)` al final, para no morder un número más largo.
3. `redactar(texto)` aplica los patrones en orden. `vistaPrevia()` ahora junta espacios, **redacta** y después corta en 200 caracteres.
4. En `TrazasService.registrar()`, el mensaje de `error` también pasa por `redactar()` y se corta en 500 caracteres: un error del proveedor puede traer el texto del cliente.
5. Repetir el `curl` del paso 1 y pedir la traza nueva. Esperado:
   ```
   Soy [email], RUT [rut], cel [telefono]. ¿Tienen polerones?
   ```

## Decir sí o sí
- Las trazas duran más que la conversación y las lee más gente: soporte, desarrollo, quien revise un incidente.
- Las expresiones regulares son una red de seguridad, no una garantía: hay formatos que se les escapan y a veces tapan algo que no era un dato personal. Lo que más protege es guardar poco: solo 200 caracteres de vista previa, nunca la conversación completa.
- También hay que decidir cuánto tiempo se guardan las trazas. El proyecto no las borra solo: en producción, define un plazo (por ejemplo 30 días) y un borrado programado.
- Las conversaciones completas siguen en la tabla `mensajes`: esas tienen sus propias reglas de acceso y de retención.

## Cierre
- `npx tsc --noEmit` sin errores y la traza nueva con `[email]`, `[rut]` y `[telefono]`.
- Con esto sabemos qué hizo el asistente. Desde la siguiente lección pasamos a la segunda pregunta: ¿lo hace bien?
