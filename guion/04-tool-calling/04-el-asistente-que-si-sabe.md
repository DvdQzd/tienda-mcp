# 4.4 El asistente que sí sabe

> Módulo 4 · Tool calling · 12 min · código: rama `modulo-04`

**Objetivo:** exponer `POST /asistente/chat` y ver al asistente responder con stock y precios reales.

## Antes de grabar
- Estado de partida: lo que quedó en 4.3.
- Primero con `.env` en `mock`; a la mitad se cambia a un proveedor real (`AI_PROVIDER`, `AI_MODEL` y la API key). Tener los dos `.env` a mano.
- `npm run start:dev` corriendo.
- Abiertos: `src/asistente/asistente.controller.ts`, `src/llm/modelo-mock.ts` y `src/productos/productos.service.ts`.
- Ensayar la pregunta con el modelo real.

## En pantalla
1. En el controlador, `INSTRUCCIONES_CHAT`:
   ```ts
   const INSTRUCCIONES_CHAT = `Eres el asistente de una tienda online chilena de poleras y polerones.
   Responde en español de Chile, breve y amable. Precios en pesos chilenos, con formato $12.990.
   Para cualquier dato de productos, precios o stock usa las herramientas: nunca inventes ni supongas.
   Si una herramienta falla, revisa lo que enviaste y corrige antes de rendirte.`;
   ```
2. Inyectar `ProductosHerramientas` en el constructor y agregar el endpoint:
   ```ts
   @Post('chat')
   @HttpCode(200)
   async chat(@Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto) {
     const resultado = await this.llm.conversar({
       instrucciones: INSTRUCCIONES_CHAT,
       pregunta,
       herramientas: this.herramientas.paraAiSdk(),
       maxPasos: 5,
     });
     return { respuesta: resultado.texto, pasos: resultado.pasos, uso: resultado.uso };
   }
   ```
3. El mock aprende a pedir herramientas (`modelo-mock.ts`): `llamarHerramienta()` devuelve un `tool-call` a la primera herramienta cuando el último mensaje es del usuario, y `responder()` resume los resultados cuando el último mensaje es de rol `tool`. Así se ve el loop sin API key.
4. Con `mock`:
   ```bash
   curl -X POST localhost:3000/asistente/chat -H 'content-type: application/json' \
     -d '{"pregunta":"¿Tienen polerones grises en talla L?"}'
   ```
   Se espera `"respuesta": "[mock] Consulté: buscar_productos (7 resultados)…"` y `"pasos": [{ "herramienta": "buscar_productos", "entrada": {}, "ok": true }]`. En la terminal del servidor: `tool buscar_productos ok`.
5. Antes del modelo real, un detalle de la búsqueda. Un modelo escribe como habla: va a buscar "polerones grises", y `buscar()` comparaba cada palabra tal cual, así que en plural no encontraba nada. En `productos.service.ts`, `buscar()` ahora:
   - pasa cada palabra a singular con `variantesDeBusqueda()` ("polerones" → poleron, "grises" → gris) y agrega la otra terminación ("negra" también busca "negro");
   - trata `s`, `m`, `l` y `xl` como talla exacta (`TALLAS`), e ignora la palabra "talla".
   ```bash
   curl 'localhost:3000/productos?q=polerones%20grises%20talla%20l'   # solo PLN-GRI-L
   ```
6. Cambiar el `.env` a un proveedor real, reiniciar y repetir el `curl`. Se espera una respuesta con los polerones grises: talla L (2 unidades) y XL (6), a $29.990. Recorrer los `pasos` y el `uso`.
7. Para comparar: la misma pregunta a `/asistente/preguntar` sigue diciendo que no tiene acceso al catálogo.

## Decir sí o sí
- Las instrucciones dicen "para cualquier dato de productos usa las herramientas, nunca inventes". La herramienta da los datos; las instrucciones hacen que el modelo la use.
- Los `pasos` sirven para depurar y para mostrarle al usuario qué consultó el asistente.
- El mock siempre llama a la primera herramienta y no redacta nada: sirve para ver el flujo, no para juzgar respuestas.
- Mira el `uso`: son al menos dos llamadas al modelo, y se cobran las dos.
- Las herramientas las usa un modelo, que no escribe como un formulario: plurales, femenino, "talla l". Una búsqueda simple y predecible que entienda eso evita respuestas de "no tenemos" cuando sí hay. Las tallas van como palabra exacta: si no, la "l" encontraría cualquier nombre con l.

## Cierre
- El `curl` con el modelo real responde con stock y precio que coinciden con `GET /productos?q=gris`.
- "¿Y si el modelo pide algo que no existe, como un SKU mal escrito? Eso vemos en la siguiente."
