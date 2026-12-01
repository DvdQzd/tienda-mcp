# 4.8 Tests de tool calling

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

**Objetivo:** probar el loop, los errores, el límite y los permisos con un modelo simulado, sin gastar tokens.

## Antes de grabar
- Estado de partida: lo que quedó en 4.7.
- No se necesita `.env` ni API key: los tests inyectan su propio modelo falso.
- `test/herramientas.spec.ts` ya escrito (copiarlo de la rama `modulo-04`, son 173 líneas): en el video se recorre, no se tipea.
- Abiertos: `test/herramientas.spec.ts`, `test/env.spec.ts` y `test/buscar.spec.ts`.

## En pantalla
1. Los ayudantes del principio del archivo:
   - `texto('…')`: una respuesta final del modelo (`finishReason: stop`).
   - `llamar('consultar_stock', { sku })`: el modelo pide una herramienta (`finishReason: tool-calls`).
   - `nombresDeTools(modelo)`: qué herramientas recibió el modelo en la primera llamada.
2. `MockLanguageModelV4` con `doGenerate` como **arreglo**: una respuesta por paso, en orden. Con una **función** que siempre pide una herramienta se arma el loop infinito.
3. Recorrer los 9 tests, en tres bloques:
   - `ProductosHerramientas` (2): sin permiso, solo las tres de lectura; con permiso, aparece `ajustar_stock`.
   - `LlmService.conversar` (2): SKU equivocado → el modelo corrige → responde, revisando con `doGenerateCalls[1]` que el modelo recibió "No existe el SKU"; y el loop cortado en `maxPasos: 3`, con 3 llamadas y `completa: false`.
   - `POST /asistente/chat` (5): un cliente y una clave equivocada no reciben `ajustar_stock`; el equipo ajusta y `GET /productos/POL-NEG-M` da 13; la resta imposible falla con `ok: false` y el stock sigue en 3; y sin pasos suficientes responde "No alcancé a terminar".
4. Dos detalles del bloque HTTP:
   - `process.env.STAFF_API_KEY` se fija **antes** de importar `AppModule`, porque `ConfigModule` lee el entorno al importarse.
   - Cada test crea su app, y cada app tiene su copia del stock (lo que hicimos en 4.7): por eso el test de la resta imposible ve 3 y no 13.
5. En `test/env.spec.ts`, el test nuevo: una `STAFF_API_KEY` de menos de 16 caracteres no deja arrancar.
6. En `test/buscar.spec.ts`, el test de la búsqueda de 4.4: "polerones grises" encuentra los dos grises, "poleras negras talla m" incluye `POL-NEG-M` y "canguro l" devuelve solo `PLN-GRI-L`.
7. Correr todo:
   ```bash
   npm test
   ```

## Decir sí o sí
- Se prueba el camino feliz, el SKU equivocado que se corrige, el loop infinito cortado y los permisos con y sin clave, sin gastar un solo token.
- El modelo falso no decide nada: tú le dictas qué herramienta pide en cada paso. Lo que se prueba es tu código: qué herramientas le entregas, qué hace con los errores y dónde corta.
- `doGenerateCalls` guarda lo que recibió el modelo en cada llamada: así se prueba qué herramientas vio y qué error leyó.

## Cierre
- `npm test` muestra `Test Files  6 passed (6)` y `Tests  34 passed (34)` (23 del módulo 3 + 9 de `herramientas.spec.ts` + 1 de `env.spec.ts` + 1 de la búsqueda).
- "El asistente ya consulta, corrige, se detiene y respeta permisos. En el módulo 5 los productos pasan a Postgres sin tocar estas herramientas."
