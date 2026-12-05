# 5b.4 Backfill por lotes

> Módulo 5b · Vectorizar tu base de datos existente · 12 min · código: rama `modulo-05b`

**Objetivo:** vectorizar todos los productos pendientes por lotes, de forma reanudable, sin bloquear el arranque de la API.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.3 (columnas creadas, todas en NULL).
- `docker compose up -d`. `.env` con `EMBEDDINGS_PROVIDER=mock`.
- Abiertos: `src/llm/embeddings.service.ts`, `src/productos/productos-vectorizacion.service.ts`, `src/productos/productos.module.ts`, `src/productos/productos.controller.ts`, `src/productos/productos.seed.ts`, `src/config/env.ts`.
- Sugerencia: la clase `ProductosVectorizacion` es larga; escribe en vivo `pendientes()` y `backfill()` y pega el resto.

## En pantalla
1. `EmbeddingsService`: agregar el getter `idModelo` (`"proveedor/modelo"`; con el mock da `mock/bolsa-de-palabras`). Lo usamos a fondo en la 5b.6.
2. En `productos-vectorizacion.service.ts`, la clase `ProductosVectorizacion` (`@Injectable`, con el repositorio de `Producto` y `EmbeddingsService`):
   - `get modelo()` → `this.embeddings.idModelo`.
   - `pendientes()`: el query builder con la definición de "pendiente":
     ```ts
     .where('(p.embedding IS NULL OR p.embedding_modelo IS DISTINCT FROM :modelo)', { modelo: this.modelo })
     ```
   - `estado()` → `{ modelo, total, vectorizados, pendientes }`.
   - `backfill({ tamanoLote = 50 })`:
     ```ts
     const lote = await this.pendientes()
       .andWhere('p.sku > :ultimoSku', { ultimoSku })
       .orderBy('p.sku')
       .limit(tamanoLote)
       .getMany();
     if (lote.length === 0) break;
     await this.vectorizarYGuardar(lote);
     ultimoSku = lote.at(-1)!.sku;
     ```
   - `vectorizarYGuardar()`: primero `this.embeddings.vectorizar(textos)` (una llamada al proveedor por lote, **fuera** de la transacción) y después, dentro de `this.repo.manager.transaction(...)`, un `tx.update()` por producto con `embedding`, `embeddingHash: hashTexto(texto, this.modelo)` y `embeddingModelo`.
3. `productos.module.ts`: agregar `ProductosVectorizacion` a `providers` y `exports`.
4. `productos.controller.ts`: inyectar `ProductosVectorizacion` y agregar `GET /productos/vectorizacion` → `this.vectorizacion.estado()`. Ponerlo **antes** de `@Get(':sku')`.
5. `env.ts`: las variables `VECTORIZAR_AL_ARRANCAR` y `SEMBRAR_DATOS_DEMO` (`'true' | 'false'`, por defecto `true`, transformadas a boolean). Agregarlas también a `.env.example`.
6. `productos.seed.ts`: inyectar `ProductosVectorizacion` y `ConfigService`. El catálogo de demo se siembra solo si `SEMBRAR_DATOS_DEMO` lo permite, y al final viene el backfill:
   ```ts
   // En una tienda real (SEMBRAR_DATOS_DEMO=false) no se agregan productos de demo.
   if (this.config.get('SEMBRAR_DATOS_DEMO', { infer: true })) await this.sembrar();
   if (this.config.get('VECTORIZAR_AL_ARRANCAR', { infer: true })) {
     void this.vectorizacion
       .backfill()
       .catch((error: Error) => this.logger.warn(`Backfill al arrancar falló: ${error.message}`));
   }
   ```
7. Reiniciar `npm run start:dev`. En el log: `Lote 1: 50 productos vectorizados (hasta …)` y `Lote 2: 59 productos vectorizados (hasta …)`.
8. `curl -s localhost:3000/productos/vectorizacion` → `{"modelo":"mock/bolsa-de-palabras","total":59,"vectorizados":59,"pendientes":0}`.
9. Demo de "solo lo pendiente":
   ```bash
   docker compose exec db psql -U postgres -d tienda -c "UPDATE productos SET embedding = NULL WHERE sku LIKE 'LIN-%'"
   curl -s localhost:3000/productos/vectorizacion   # pendientes: 6
   ```
   Reiniciar la app → `Lote 1: 6 productos vectorizados (hasta LIN-…)`. No se volvió a pagar por los otros 53.

## Decir sí o sí
- Se pagina por llave (`sku > último`), no con OFFSET. Aquí OFFSET sería un error seguro: cada lote que guardas deja de estar pendiente, así que un `OFFSET 50` se saltaría justo los 50 siguientes. Con la llave, además, nunca se vuelve a pedir la misma fila.
- Cada lote va en su propia transacción y la llamada al proveedor queda fuera de ella: no tienes la base bloqueada mientras esperas a una API.
- "Pendiente" se define en SQL (sin vector, o con otro modelo), así que el proceso es idempotente: correrlo dos veces no cuesta el doble, y si se cae en el lote 7, lo hecho en los lotes 1 a 6 queda guardado y la siguiente corrida sigue desde ahí. Lo comprobamos con un test en la 5b.9.
- Al arrancar corre en segundo plano (`void`, con su propio `catch`): la API queda disponible al tiro y una falla del proveedor no tumba la app. Con millones de filas conviene `VECTORIZAR_AL_ARRANCAR=false` y correrlo como script (5b.6).
- `SEMBRAR_DATOS_DEMO=false` en una tienda real: el backfill vectoriza tu catálogo, sin mezclarle los 59 productos de demo.
- `GET /productos/vectorizacion` va antes de `GET /productos/:sku`: si no, Nest lo toma como un SKU llamado "vectorizacion" y responde 404.

## Cierre
- `GET /productos/vectorizacion` muestra `pendientes: 0`, y después del `UPDATE` el reinicio vectoriza solo esas 6 filas.
- "Ya está todo vectorizado. Pero la tienda sigue viva: mañana alguien cambia una descripción y ese vector queda mintiendo. Eso resolvemos ahora."

## A fondo

### Qué es un backfill
Backfill es llenar después una columna nueva para todas las filas que ya existían. Aquí significa llamar al proveedor de embeddings por cada producto que todavía no tiene vector (o lo tiene de otro modelo) y guardar el resultado.

Lo que lo hace difícil no es el código. Es que en una tienda real la tabla puede ser enorme, el proveedor puede fallar a la mitad y la tienda sigue vendiendo y editando mientras tanto.

### La consulta de cada lote
`backfill()` repite esta consulta hasta que vuelve vacía. El SQL que genera TypeORM es, en esencia:

```sql
SELECT "p"."sku", "p"."nombre", "p"."descripcion", "p"."categoria",
       "p"."talla", "p"."color", "p"."precio_clp", "p"."stock"
FROM "productos" "p"
WHERE (p.embedding IS NULL OR p.embedding_modelo IS DISTINCT FROM $1)
  AND p.sku > $2
ORDER BY "p"."sku" ASC
LIMIT 50
```

Las tres columnas de embedding no aparecen en el `SELECT` por el `select: false` (5b.3). `$1` es `mock/bolsa-de-palabras` y `$2` empieza como `''`, que es menor que cualquier SKU.

### Por qué paginar por llave y no con OFFSET
Con OFFSET, la segunda página sería "los pendientes, saltando los primeros 50". Pero los primeros 50 ya no son pendientes: los acabas de vectorizar. Con los 59 del catálogo:

1. Lote 1: `LIMIT 50 OFFSET 0` trae 50 y los vectoriza. Quedan 9 pendientes.
2. Lote 2: `LIMIT 50 OFFSET 50` sobre esos 9 no trae nada.
3. El backfill termina con 9 productos sin vector y sin ningún error.

Con la llave, el lote 2 pide "pendientes con `sku > 'ultimo del lote 1'`" y trae los 9. Además, `sku` es la llave primaria y tiene índice btree, así que `sku > $2 ORDER BY sku LIMIT 50` no recorre lo ya procesado. La documentación de Postgres advierte que las filas saltadas por OFFSET igual se calculan dentro del servidor: con millones de filas, cada página es más lenta que la anterior.

### Si "pendiente" ya excluye lo hecho, ¿para qué `sku > último`?
Para garantizar que el ciclo avanza y termina. Imagina que, mientras se vectoriza el lote 1, alguien edita `DRY-AZU-M` y su `actualizar()` vuelve a poner el embedding en NULL. Sin el cursor, el backfill lo volvería a traer, y en un caso patológico podría dar vueltas para siempre. Con el cursor, cada fila se visita como mucho una vez por corrida. Lo que quede atrás lo arregla el evento (5b.5) o la próxima corrida.

### El tamaño del lote
`tamanoLote = 50` equilibra varias cosas:

- **Llamadas al proveedor.** Un lote es una llamada a `embedMany()`. Si el lote supera el límite del modelo, el AI SDK lo parte solo según `maxEmbeddingsPerCall`. En las versiones instaladas: 2048 para OpenAI, 100 para Google y 100 para el mock.
- **Rate limits.** Los proveedores limitan tokens y requests por minuto. Lotes grandes llegan antes al límite; con un error 429, el AI SDK reintenta (`maxRetries: 2`, con espera exponencial) solo errores marcados como reintentables.
- **Trabajo perdido si falla.** Si el proveedor responde pero la transacción falla, pagaste ese lote y no quedó guardado. Con 50, pierdes como mucho 50.
- **Locks.** La transacción del lote bloquea esas filas hasta el `COMMIT`. Un `PATCH` sobre una de ellas espera ese rato.

### Dos pasos: proveedor fuera, base dentro
`vectorizarYGuardar()` hace primero `this.embeddings.vectorizar(textos)` y después abre la transacción con un `tx.update()` por producto.

Si la llamada al proveedor fuera dentro de la transacción, tendrías una conexión del pool ocupada y una transacción abierta durante segundos, esperando una API externa. El pool de `pg` tiene 10 conexiones por defecto: unos pocos backfills o requests lentos lo agotan y la API entera empieza a esperar.

¿Por qué una transacción por lote y no una para todo? Una transacción de millones de filas mantiene locks durante horas y, si falla al final, se pierde todo. ¿Y sin transacción? También funcionaría (cada `UPDATE` sería su propio commit), pero un lote podría quedar a medias. Con la transacción, el lote queda entero o no queda.

Son 50 `UPDATE` separados, uno por fila. Un solo `UPDATE ... FROM (VALUES ...)` ahorraría viajes a la base; con 50 filas no vale la complejidad.

### Idempotente y reanudable
"Pendiente" vive en la base, no en memoria. Por eso:

- Correrlo dos veces seguidas: la segunda no encuentra nada y no llama al proveedor.
- Si se cae en el lote 7, los lotes 1 a 6 ya hicieron commit. La siguiente corrida vuelve a calcular "pendiente" y sigue desde ahí.

No hace falta guardar "voy en el SKU tal" en ningún lado.

### Correr en segundo plano al arrancar
Nest espera (`await`) cada `onApplicationBootstrap()` antes de terminar de iniciar la app. Si el hook hiciera `await this.vectorizacion.backfill()`, la API no respondería hasta terminar de vectorizar todo.

Con `void this.vectorizacion.backfill().catch(...)`, el hook lanza la promesa y retorna al tiro:

- `void` deja explícito que no se espera a propósito (y calma la regla de lint de promesas flotantes).
- El `.catch()` es obligatorio. Desde Node 15, una promesa rechazada sin manejar termina el proceso. Sin el `catch`, una caída del proveedor tumbaría la tienda.

Un detalle que el código no resuelve: con dos réplicas de la app y `VECTORIZAR_AL_ARRANCAR=true`, las dos hacen backfill a la vez sobre las mismas filas. No se corrompe nada (las dos escriben lo mismo), pero pagas dos veces. Las salidas típicas son correr el backfill como script en un solo lugar (5b.6), un advisory lock de Postgres (`pg_try_advisory_lock`) o tomar filas con `FOR UPDATE SKIP LOCKED`.

### Las variables de entorno booleanas
```ts
z.enum(['true', 'false']).default('true').transform((v) => v === 'true')
```

¿Por qué no `z.coerce.boolean()`? Porque aplica `Boolean(input)`, y `Boolean('false')` es `true`: cualquier string no vacío es verdadero. Lo comprobé con zod 4.6.7. Zod 4 también trae `z.stringbool()`, que entiende "false", "no" y "off". El `enum` es más estricto: un `VECTORIZAR_AL_ARRANCAR=flase` falla al arrancar en vez de pasar en silencio.

### El orden de las rutas
Nest registra las rutas en Express en el orden de los métodos del controlador. `@Get(':sku')` calza con cualquier segmento, incluido "vectorizacion". Si va primero, `porSku('vectorizacion')` lanza `NotFoundException` y respondes 404 con `No existe el SKU vectorizacion`.

### Errores típicos
- **Se vectorizaron 50 y el resto no**: estás paginando con OFFSET, o el cursor no se actualiza (`ultimoSku = lote.at(-1)!.sku`).
- **La app no responde al arrancar**: el backfill está con `await` en el hook.
- **La app se cae al arrancar sin el proveedor**: falta el `.catch()`.
- **`Nest can't resolve dependencies of the ProductosSeed`**: falta `ProductosVectorizacion` en `providers` de `ProductosModule`.
- **404 en `GET /productos/vectorizacion`**: la ruta quedó después de `:sku`.

### Para leer más
- https://www.postgresql.org/docs/current/queries-limit.html
- https://ai-sdk.dev/docs/reference/ai-sdk-core/embed-many
- https://docs.nestjs.com/fundamentals/lifecycle-events
- https://zod.dev/api
