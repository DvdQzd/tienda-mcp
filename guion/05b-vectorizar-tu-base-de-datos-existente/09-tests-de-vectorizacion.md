# 5b.9 Tests de vectorización

> Módulo 5b · Vectorizar tu base de datos existente · 8 min · código: rama `modulo-05b`

**Objetivo:** probar lo que cuesta plata si falla: que no se pague dos veces, que una caída a la mitad se recupere y que un cambio de precio no gaste tokens.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.8 (o la rama `modulo-05b`).
- `docker compose up -d` (los tests usan la base `tienda_test`, que crea el mismo compose).
- No hace falta `.env` especial: `test/setup.ts` fuerza los modelos mock.
- Abiertos: `test/setup.ts`, `test/helpers.ts`, `test/vectorizacion.spec.ts`, `test/buscar.spec.ts`.

## En pantalla
1. Ajustes a lo que ya existía:
   - `test/setup.ts`: `process.env.VECTORIZAR_AL_ARRANCAR = 'false'`. Los tests vectorizan cuando lo necesitan; un backfill en segundo plano compitiendo con el test lo haría impredecible.
   - `test/helpers.ts`: `crearApp({ vectorizarProductos: true })` corre `backfill()` después del seed.
   - `test/herramientas.spec.ts`: `recomendar_productos` entra en la lista de herramientas de lectura.
   - `test/buscar.spec.ts`: el catálogo creció de 7 a 59, así que las aserciones pasan de "exactamente estos SKU" a "contiene estos SKU y todos cumplen el filtro", y el enum de colores ahora tiene 7.
2. `test/vectorizacion.spec.ts`. Primero el espía: `embeddingsEspia()` es el mismo mock (`bolsa-de-palabras-v2`), pero cuenta llamadas (`doEmbedCalls`) y puede fallar en la llamada N (`fallarEnLlamada`).
3. Recorrer los 12 tests, por bloque:
   - **Qué se vectoriza** (1): el texto deja fuera precio, stock y talla.
   - **Backfill** (3): vectoriza todo en `ceil(total / 20)` lotes y la segunda corrida no llama al proveedor; si se cae en el segundo lote, quedan 20 vectorizados y la siguiente corrida termina el resto; las filas con otro modelo vuelven a quedar pendientes.
   - **Sincronización al editar** (4): cambiar el precio no llama al modelo; cambiar la descripción cambia el hash (con `vi.waitFor`, porque el evento es asíncrono); un producto creado por `POST /productos` se vectoriza solo; un PATCH de precio no borra la descripción, no devuelve `embedding` y sin clave da 403.
   - **Búsqueda por significado** (4): "un regalo para alguien que ama la montaña" → Polera estampada Cordillera; los filtros de talla y stock se respetan; "zapatillas" no devuelve nada; `GET /productos/vectorizacion` responde con `pendientes: 0`.
4. Correr:
   ```bash
   npm test
   ```
   → `Test Files  8 passed (8)` y `Tests  50 passed (50)`.

## Decir sí o sí
- Se prueba que la segunda corrida del backfill no llama al proveedor, que una caída a la mitad se recupera y que un cambio de precio no gasta tokens. Esos son los bugs que cuestan plata en producción.
- La base es real (Postgres con pgvector); lo único falso es el modelo de embeddings, y el espía nos deja contar cuántas veces lo llamamos.
- Para algo asíncrono, `vi.waitFor` reintenta la aserción hasta que se cumple: nada de `sleep` largos adivinando cuánto se demora.

## Cierre
- `npm test` con los 50 tests en verde (38 del 5a + 12 nuevos).
- "El catálogo ya se busca por significado y se mantiene solo. Pero si el proveedor se cae, el evento se pierde hasta el próximo backfill: en el módulo 6 la vectorización pasa a una cola con reintentos."
