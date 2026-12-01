# 3.1 El texto libre no le sirve a tu código

> Módulo 3 · Salida estructurada · 6 min · código: rama `modulo-03`

**Objetivo:** que se entienda por qué, para que el código pueda actuar, el modelo tiene que responder un objeto y no un párrafo.

## Antes de grabar
- Estado de partida: rama `modulo-02`, sin cambios. Esta lección no toca código.
- Sin Docker: el módulo 3 no usa Postgres ni Redis.
- `.env` con un proveedor real (`AI_PROVIDER=anthropic` u otro, `AI_MODEL` y su API key, como quedó al final del módulo 2). Con `mock` la respuesta es un eco y no se ve el párrafo.
- `npm run start:dev` corriendo. Una terminal para `curl` y otra con el REPL de Node (`node`).

## En pantalla
1. En la terminal, la pregunta de siempre al endpoint del módulo 2:
   ```bash
   curl -X POST localhost:3000/asistente/preguntar -H 'content-type: application/json' \
     -d '{"pregunta":"Busco un polerón gris talla L por menos de 35 lucas"}'
   ```
   Resultado: un párrafo amable (y que además dice que no tiene acceso al catálogo).
2. Pregunta en voz alta: «¿cómo saco de aquí la talla para buscar en el catálogo?». En el REPL de Node, el intento ingenuo:
   ```javascript
   const talla = (t) => /talla\s+(S|M|L|XL)\b/i.exec(t)?.[1];
   talla('polerón gris talla L');   // 'L'
   talla('tallita L');              // undefined
   talla('¿la L te queda?');        // undefined
   talla('talla l, o si no la M');  // 'l' (en minúscula, y se perdió la M)
   ```
3. Mostrar lo que de verdad necesita el código (en un comentario o en una nota, no se guarda en el repo):
   ```json
   { "categoria": "poleron", "color": "gris", "talla": "L", "precioMaxClp": 35000 }
   ```
4. Abrir el diagrama del `README.md` del módulo y recorrerlo rápido: schema con los datos del catálogo → `extraer()` → `filtrar()` → plan B si el modelo no cumple.

## Decir sí o sí
- Para que el código actúe necesita datos, no prosa. Un párrafo sirve para una persona; un `if` no puede leerlo.
- Parsear el texto del modelo con regex es una pelea perdida: la gente escribe «tallita», «la L», «35 lucas», «plomo».
- Es la regla del curso del módulo 1: **el modelo decide y redacta, el código ejecuta y garantiza.** Aquí el modelo entiende el mensaje y lo traduce a un objeto; el código busca con ese objeto.
- Lo que vamos a construir: `POST /asistente/buscar`, que devuelve los filtros que entendió el modelo y los productos que encontró el código.

## Cierre
- Comprobación: no hubo cambios de código; el REPL se cierra sin guardar nada (`git status` limpio).
- Siguiente: en 3.2 le pedimos al modelo exactamente ese objeto, con un schema de Zod, y lo recibimos ya validado y tipado.
