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

## A fondo

### Qué tapa cada patrón
"Redactar", en este contexto, es tapar un dato sensible con una etiqueta antes de guardarlo. `redactar()` aplica cuatro expresiones regulares en orden, cada una con `replace` global (`/g`):

```ts
[/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
[/\b(?:\d[ -]?){12,18}\d\b/g, '[tarjeta]'],
[/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, '[rut]'],
[/(?<![\w+])(?:\+?56[\s-]?)?9[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g, '[telefono]'],
```

- **Email**: algo antes de `@`, un dominio y al menos un `.algo`. `ana.perez+tienda@gmail.com` cae entero gracias al `+` en la clase.
- **Tarjeta**: de 12 a 18 grupos "dígito y quizás un espacio o guion", más un dígito final: de 13 a 19 dígitos. `\b` en los extremos evita tomar un pedazo de un número más largo.
- **RUT**: 1 o 2 dígitos, puntos opcionales, guion obligatorio y dígito verificador (`0-9`, `k` o `K`).
- **Celular**: `+56` o `56` opcional, el 9 del móvil y 8 dígitos en dos grupos de 4. `(?<![\w+])` es un *lookbehind* negativo: "lo que viene antes no puede ser letra, dígito ni `+`". `(?!\d)` es un *lookahead* negativo: "lo que viene después no puede ser un dígito". Ninguno de los dos consume caracteres.

¿Por qué no `\b`? Un `\b` solo existe entre un carácter de palabra (`\w`) y uno que no lo es. Entre un espacio y un `+` no hay límite (ninguno es `\w`), y entre el 6 y el 9 de `56912345678` tampoco (los dos lo son). El lookbehind dice lo que de verdad se busca: que el número no empiece en medio de otra palabra u otro número.

### Por qué importa el orden
Cada patrón trabaja sobre el texto que dejó el anterior. Con el número `56 9 1234 5678 9012` (15 dígitos con espacios):
- Tarjeta primero: queda `[tarjeta]`.
- Teléfono primero: queda `[telefono] 9012`. Los últimos dígitos quedan a la vista y además el texto ya no parece tarjeta.

Por eso la tarjeta va antes. El email va primero porque su parte local puede contener dígitos que otro patrón tomaría a medias.

### Falsos positivos y falsos negativos
Probé el `redactar()` de la rama con algunos textos:

| Texto | Resultado | Tipo de error |
| --- | --- | --- |
| `pedido 912345678 listo` | `pedido [telefono] listo` | falso positivo |
| `orden 1234567890123` | `orden [tarjeta]` | falso positivo |
| `RUT 12345678K` (sin guion) | sin cambios | falso negativo |
| `+56 2 2123 4567` (teléfono fijo) | sin cambios | falso negativo |
| `POL-NEG-M`, `talla L`, `quedan 3` | sin cambios | correcto |

Nombres, direcciones y números de pedido largos nunca se tapan. Por eso el guion insiste: las regex son una red, no una garantía. La alternativa seria es un detector de PII dedicado (servicios de nube o librerías con modelos), con más costo y latencia; para una vista previa de 200 caracteres no se justificó.

### Dónde se aplica y en qué orden
```ts
const limpio = redactar(texto.replace(/\s+/g, ' ').trim());
return limpio.length > largo ? `${limpio.slice(0, largo)}…` : limpio;
```

1. Junta espacios: `+56 9\n8765 4321` pasa a `+56 9 8765 4321`, que el patrón sí reconoce.
2. Redacta.
3. Corta en 200 caracteres.

Redactar antes de cortar es importante. Si cortaras primero, un correo podría quedar como `ana.perez@gm` justo en el borde: ya no cumple el patrón (le falta el `.algo`) y quedaría guardado a medias pero reconocible.

El mensaje de `error` también pasa por `redactar()` y se corta en 500 caracteres. Un error de validación del proveedor puede citar parte del prompt, y el prompt trae lo que escribió el cliente.

### Minimizar y retener
Los principios de protección de datos repiten dos ideas que aquí se aplican directo:
- **Minimización**: guarda solo lo que necesitas para el propósito. Para depurar basta con el inicio de la pregunta, las herramientas y los números; no hace falta la conversación.
- **Retención**: define cuánto tiempo guardas cada cosa. Un borrado programado podría ser un `DELETE FROM trazas_llm WHERE creado < now() - interval '30 days'` en un cron o en un job repetible de BullMQ. El proyecto no lo trae.

Las trazas solo las ve el equipo (`x-staff-key`), pero eso no reemplaza a lo anterior: una clave compartida se filtra, y un respaldo de la base se copia a otros lados.

### Errores típicos
- **Una vista previa sin redactar en filas viejas**: `redactar()` solo actúa al guardar. Las trazas de 8.2 y 8.3 siguen con los datos; bórralas si grabaste con datos reales.
- **Una regex que "no funciona" en un test con `.test()`**: con `/g`, `RegExp.prototype.test` recuerda `lastIndex` entre llamadas. Aquí se usa `replace`, que no tiene ese problema, pero ojo si reutilizas `PATRONES` para detectar.
- **Se tapó un SKU o un precio**: agrega el caso al test `no toca SKUs, precios ni tallas` antes de ajustar el patrón.

### Para leer más
- https://developer.mozilla.org/docs/Web/JavaScript/Reference/Regular_expressions/Lookbehind_assertion
