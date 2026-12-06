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
   - `test/buscar.spec.ts`: el catálogo creció de 7 a 59, así que las aserciones pasan de "exactamente estos SKU" a "contiene estos SKU y todos cumplen el filtro", y el enum de colores ahora tiene 7. El test de "polera" contra "polerón" compara con `filtrar({ categoria })`: misma categoría y mismo total.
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
   → `Test Files  8 passed (8)` y `Tests  53 passed (53)`.

## Decir sí o sí
- Se prueba que la segunda corrida del backfill no llama al proveedor, que una caída a la mitad se recupera y que un cambio de precio no gasta tokens. Esos son los bugs que cuestan plata en producción.
- La base es real (Postgres con pgvector); lo único falso es el modelo de embeddings, y el espía nos deja contar cuántas veces lo llamamos.
- Para algo asíncrono, `vi.waitFor` reintenta la aserción hasta que se cumple: nada de `sleep` largos adivinando cuánto se demora.

## Cierre
- `npm test` con los 53 tests en verde (41 del 5a + 12 nuevos).
- "El catálogo ya se busca por significado y se mantiene solo. Pero si el proveedor se cae, el evento se pierde hasta el próximo backfill: en el módulo 6 la vectorización pasa a una cola con reintentos."

## A fondo

### Qué se prueba y por qué estos tests
Los bugs de vectorización casi nunca rompen la app. Rompen la factura o la calidad, en silencio:

- Un backfill que no es idempotente paga todo de nuevo en cada arranque.
- Un backfill que no se recupera deja productos sin vector para siempre.
- Una edición de precio que re-vectoriza gasta tokens en cada oferta.
- Un vector viejo recomienda cosas que ya no existen.

Ninguno de esos lanza una excepción. Por eso los tests cuentan llamadas y miran la base, en vez de solo revisar que "no falla".

### Base real, modelo falso
`crearApp()` levanta la app completa contra `tienda_test` (Postgres con pgvector de verdad). Solo reemplaza dos providers con `overrideProvider`: `LLM_MODEL` y `EMBEDDING_MODEL`. Todo lo demás (TypeORM, las migraciones, el SQL con `<=>`, los eventos) corre igual que en producción.

Después de `app.init()`, deja la base en un estado conocido: `TRUNCATE` de las tres tablas, `sembrar()` (59 productos), `indexarCarpeta()` (5 políticas) y, con `vectorizarProductos: true`, un `backfill()`.

`vitest.config.ts` tiene `fileParallelism: false`: todos los archivos comparten `tienda_test`, así que corren de a uno.

### El espía de embeddings
```ts
function embeddingsEspia({ fallarEnLlamada }: { fallarEnLlamada?: number } = {}) {
  let llamadas = 0;
  return new MockEmbeddingModelV4({
    provider: 'mock',
    modelId: 'bolsa-de-palabras-v2',
    maxEmbeddingsPerCall: 100,
    doEmbed: async ({ values }) => {
      llamadas += 1;
      if (llamadas === fallarEnLlamada) throw new Error('el proveedor se cayó');
      return { embeddings: values.map(vectorizar), warnings: [] };
    },
  });
}
```

`MockEmbeddingModelV4` (de `ai/test`) guarda cada llamada en `doEmbedCalls`, con sus `values`. El espía usa la misma función `vectorizar()` del mock, así que los vectores son idénticos a los de la app.

El `modelId` tiene que ser `bolsa-de-palabras-v2`, igual que el mock normal. Si fuera otro, `idModelo` cambiaría y todas las filas parecerían "de otro modelo".

### Contar llamadas, paso a paso
En "vectoriza todo por lotes y una segunda corrida no hace nada":

1. `crearApp()` ya hizo llamadas para indexar las políticas. El test las guarda en `llamadasPorIndexarPoliticas`.
2. `backfill({ tamanoLote: 20 })` sobre 59 pendientes hace `ceil(59 / 20) = 3` lotes: 20, 20 y 19.
3. Cada lote es una llamada a `doEmbed`, porque 20 es menor que `maxEmbeddingsPerCall` (100). Por eso `llamadas - llamadasPorIndexarPoliticas` es igual a `r.lotes`.
4. La segunda corrida no encuentra pendientes: `procesados: 0`, `lotes: 0` y `doEmbedCalls.length` no cambia.

### Simular una caída a la mitad
En "si se cae a la mitad", el comentario del test hace la cuenta:

1. Llamadas 1 a 5: `indexarCarpeta()` hace un `embedMany` por política, y hay 5.
2. Llamada 6: lote 1 del backfill (20 productos). Hace commit.
3. Llamada 7: lote 2. El espía lanza `el proveedor se cayó` y `backfill()` rechaza.

Un detalle: el error es un `Error` común. El AI SDK solo reintenta errores de API marcados como reintentables (`APICallError` con `isRetryable`), así que este no se reintenta pese a `maxRetries: 2`. Un 503 real del proveedor sí se reintentaría.

Resultado: 20 vectorizados. La segunda corrida procesa exactamente los pendientes que quedaban (39) y termina en 0. Es la prueba de que el diseño de la 5b.4 (una transacción por lote, "pendiente" definido en SQL) es reanudable.

Ojo con la fragilidad del número 7: depende de cuántas políticas hay. Si agregas un sexto archivo en `docs/politicas/`, la llamada 7 pasa a ser el lote 1 y el test cambia de significado. Otra cosa: en `app.init()`, `DocumentosSeed` solo indexa si `desactualizados()` da `true`. Como las políticas ya quedan indexadas con el mismo modelo por los tests anteriores, ahí no se gasta ninguna llamada.

### Esperar algo asíncrono sin adivinar
El listener de `producto.texto-cambiado` corre en un `setImmediate` (5b.5). Cuando `actualizar()` retorna, el vector nuevo todavía no existe.

```ts
await vi.waitFor(async () => {
  const despues = await leer(app, 'LIN-BEI-M');
  expect(despues.tiene).toBe(true);
  expect(despues.hash).not.toBe(antes.hash);
});
```

`vi.waitFor` ejecuta la función y, si lanza (un `expect` que falla), la reintenta cada 50 ms hasta 1000 ms. Esos son los valores por defecto en la versión instalada (vitest 5.1.2). En cuanto pasa, sigue. Si se acaba el tiempo, falla con el último error.

Comparado con `await sleep(2000)`: el `sleep` siempre espera lo mismo (tests lentos) y, si la máquina está cargada, a veces no alcanza (tests intermitentes). `waitFor` espera lo justo.

El test "cambiar el precio no vuelve a vectorizar" sí usa un `setTimeout` de 50 ms. Ahí no hay nada que esperar que ocurra: se da un margen para que, si hubiera un evento por error, alcance a correr. Probar que algo *no* pasa siempre necesita una ventana de tiempo.

### Leer la base directo
`leer()` consulta con SQL crudo: `embedding IS NOT NULL AS tiene, embedding_hash AS hash`. Las columnas son `select: false`, así que un `findOneBy()` no las traería. Y no se trae el vector completo: para el test basta saber si existe y si cambió.

El test "las filas vectorizadas con otro modelo vuelven a quedar pendientes" hace un `UPDATE` directo (`embedding_modelo = 'otro/modelo'` en los 6 SKU `LIN-%`). Simula un cambio de modelo sin tener que construir otro mock.

### Por qué cambiaron los tests de `buscar.spec.ts`
Con 59 productos, "exactamente estos SKU" se rompe cada vez que crece el catálogo. Las aserciones nuevas prueban la propiedad, no la lista:

- Todos cumplen el filtro (`categoria`, `precioClp <= 30000`, `stock > 0`).
- Vienen ordenados por precio.
- Incluyen el SKU esperado (`toContain('PLN-GRI-L')`).

Es más robusto y además describe mejor qué promete `filtrar()`. El test del enum pasa a 7 colores porque el schema se arma con los colores que hay en la base.

### `VECTORIZAR_AL_ARRANCAR=false` en `test/setup.ts`
Sin esto, cada `app.init()` lanzaría un backfill en segundo plano. Correría en paralelo con el `TRUNCATE` y la siembra del helper, y con el backfill explícito del test. Los conteos de llamadas serían impredecibles y podría haber escrituras después de que el test terminó.

### Errores típicos
- **El conteo de llamadas no calza por pocas**: hay un backfill en segundo plano (revisa `setup.ts`), o el `modelId` del espía no es el del mock.
- **`vi.waitFor` se vence a los 1000 ms**: el evento no se emitió (el texto no cambió) o el listener falló. Mira el log `No se pudo vectorizar ...`.
- **Fallas al correr un archivo solo, pero no la suite (o al revés)**: dependencia del estado que dejó otro test, como las políticas ya indexadas.
- **`Tests 52 passed` en vez de 53**: el test nuevo está con `it.skip` o el archivo no calza con `test/**/*.spec.ts`.

### Para leer más
- https://vitest.dev/api/vi.html
- https://ai-sdk.dev/docs/ai-sdk-core/testing
