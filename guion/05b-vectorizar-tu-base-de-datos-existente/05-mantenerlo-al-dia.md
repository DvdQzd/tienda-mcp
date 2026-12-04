# 5b.5 Mantenerlo al día

> Módulo 5b · Vectorizar tu base de datos existente · 12 min · código: rama `modulo-05b`

**Objetivo:** crear y editar productos por la API y re-vectorizar solo cuando cambia el texto, con un evento.

## Antes de grabar
- Estado de partida: lo que quedó en la 5b.4 (59 productos vectorizados).
- `docker compose up -d`. `.env` con `EMBEDDINGS_PROVIDER=mock` y `STAFF_API_KEY` (mínimo 16 caracteres). En la terminal de las demos: `export STAFF_API_KEY=<la misma del .env>`.
- Abiertos: `src/app.module.ts`, `src/productos/productos.service.ts`, `src/productos/productos-vectorizacion.service.ts`, `src/productos/productos.controller.ts`.

## En pantalla
1. Instalar el paquete y registrarlo:
   ```bash
   npm install @nestjs/event-emitter
   ```
   En `app.module.ts`, `EventEmitterModule.forRoot()` en `imports`.
2. En `productos-vectorizacion.service.ts`: `export const EVENTO_TEXTO_CAMBIADO = 'producto.texto-cambiado'`, y en la clase:
   ```ts
   async sincronizar(sku: string) {
     const producto = await this.pendientes().andWhere('p.sku = :sku', { sku }).getOne();
     if (producto) await this.vectorizarYGuardar([producto]);
   }

   @OnEvent(EVENTO_TEXTO_CAMBIADO, { async: true })
   async alCambiarTexto({ sku }: { sku: string }) {
     try {
       await this.sincronizar(sku);
     } catch (error) {
       this.logger.warn(`No se pudo vectorizar ${sku}; queda pendiente: ${(error as Error).message}`);
     }
   }
   ```
3. En `ProductosService`, inyectar `EventEmitter2` y escribir `actualizar()`:
   ```ts
   const actual = await this.porSku(sku);
   if (Object.keys(cambios).length === 0) return actual; // nada que cambiar
   const nuevo = { ...actual, ...cambios };
   const cambioElTexto = textoParaEmbedding(actual) !== textoParaEmbedding(nuevo);

   await this.repo.update(actual.sku, {
     ...cambios,
     ...(cambioElTexto && { embedding: null, embeddingHash: null, embeddingModelo: null }),
   });
   if (cambioElTexto) this.eventos.emit(EVENTO_TEXTO_CAMBIADO, { sku: actual.sku });
   ```
   Y `crear()`: SKU en mayúsculas, `insert` y el mismo evento. Si el SKU ya existe, el `insert` falla con el código `23505` de Postgres (llave duplicada) y respondemos 409 (`ConflictException`). Revisar antes con `existsBy` no basta: dos `POST` con el mismo SKU al mismo tiempo pasarían los dos la revisión; la llave primaria decide siempre.
4. En el controlador: los schemas de Zod (`camposProducto`, `productoSchema` con defaults solo al crear, `cambiosSchema` sin `sku` ni `stock` y con `.partial()`), `POST /productos` y `PATCH /productos/:sku`, los dos protegidos con `soloEquipo()` (header `x-staff-key`, vía `AccesoService`).
5. Demo: cambio de precio. Antes y después, mirar el hash:
   ```bash
   docker compose exec db psql -U postgres -d tienda -c "SELECT sku, precio_clp, left(embedding_hash, 12) AS hash FROM productos WHERE sku = 'LIN-BEI-M'"
   curl -s -X PATCH localhost:3000/productos/LIN-BEI-M -H 'content-type: application/json' -H "x-staff-key: $STAFF_API_KEY" -d '{"precioClp":22990}'
   ```
   → el precio cambia, el hash es el mismo: no se llamó al modelo.
6. Demo: cambio de descripción.
   ```bash
   curl -s -X PATCH localhost:3000/productos/LIN-BEI-M -H 'content-type: application/json' -H "x-staff-key: $STAFF_API_KEY" -d '{"descripcion":"Polera de lino para el calor del desierto de Atacama."}'
   ```
   Repetir el `SELECT` → hash distinto (el vector nuevo ya está). Dejar el producto como estaba, para que la búsqueda de las lecciones siguientes dé lo mismo que en el guion:
   ```bash
   curl -s -X PATCH localhost:3000/productos/LIN-BEI-M -H 'content-type: application/json' -H "x-staff-key: $STAFF_API_KEY" -d '{"precioClp":24990,"descripcion":"Polera liviana de lino, fresca y transpirable para el calor del verano, la playa o vacaciones al norte."}'
   ```
7. Demo: sin clave → `403 Solo el equipo puede editar productos`.
8. (Opcional) `POST /productos` con un producto nuevo y ver en `GET /productos/vectorizacion` que `total` sube a 60 y `pendientes` vuelve a 0. Después, borrarlo (`docker compose exec db psql -U postgres -d tienda -c "DELETE FROM productos WHERE sku = '<el SKU>'"`) para que la 5b.6 cuente 59.

## Decir sí o sí
- Nunca debe quedar un vector que describe otra cosa: es preferible "sin vector por unos segundos" a un vector equivocado. Por eso el embedding se pone en NULL en el **mismo** UPDATE que cambia el texto.
- Si solo cambia el precio, el texto es el mismo y el embedding sigue sirviendo: no se paga de nuevo.
- Por ahora el evento corre en el mismo proceso y sin reintentos. Si falla, el producto queda pendiente y el próximo backfill lo arregla. En el módulo 6 lo pasamos a una cola con reintentos.
- Todavía queda una carrera: si alguien edita el texto *mientras* esperamos al proveedor, podemos guardar el vector del texto viejo. La cerramos en la 6.3 con escritura optimista.
- El stock no se edita por PATCH: sigue pasando por `ajustarStock()`, que es atómico y deja motivo.
- Anécdota útil: al principio el PATCH de precio borraba la descripción, porque el schema de Zod tenía `.default('')` y `.partial()` lo mantiene. Los defaults van solo en el schema de creación.

## Cierre
- `npx tsc --noEmit` sin errores. Cambiar el precio deja el mismo hash; cambiar la descripción lo cambia.
- "Cada vector sabe de qué texto salió. Falta que sepa con qué modelo: si mañana cambias de proveedor, todo lo que tienes deja de servir."

## A fondo

### El problema: tres formas de mantener los vectores al día
Cuando cambia el texto de un producto, su vector queda viejo. Hay que calcular otro. La pregunta es *cuándo* y *quién* lo hace. Hay tres respuestas típicas.

**1. Síncrono, dentro del request.** `actualizar()` llama al proveedor, espera el vector y lo guarda antes de responder.

- A favor: lo más simple. Cuando el `PATCH` responde, el vector ya está al día.
- En contra: cada edición tarda lo que tarde el proveedor (cientos de milisegundos o segundos). Y si el proveedor está caído, tienes que elegir entre fallar la edición (la tienda no puede cambiar un precio porque una API de IA no responde) o guardar sin vector (y entonces igual necesitas otro mecanismo para arreglarlo después).

**2. Eventos en el mismo proceso (este módulo).** `actualizar()` guarda, emite `producto.texto-cambiado` y responde. Un listener calcula el vector después.

- A favor: el `PATCH` responde rápido, no hay infraestructura nueva y el código queda separado: `ProductosService` no sabe nada de embeddings, solo avisa.
- En contra: el evento vive en memoria. Si el proceso se reinicia (un deploy, un crash) entre el `UPDATE` y el listener, el evento se pierde. No hay reintentos. No hay control de concurrencia: importar 10.000 productos emite 10.000 eventos y lanza 10.000 llamadas al proveedor casi a la vez, que terminan en errores 429. Con varias réplicas, cada una procesa solo sus propios eventos.

**3. Una cola persistente (módulo 6, BullMQ).** `actualizar()` encola un job en Redis. Un worker lo procesa.

- A favor: el job sobrevive a reinicios, se reintenta con espera, se puede limitar la concurrencia y el ritmo, y se ve cuántos hay pendientes.
- En contra: Redis es otra pieza que operar. Y la entrega es "al menos una vez": un job puede correr dos veces, así que el handler tiene que ser idempotente.

Hay alternativas más pesadas, como el patrón outbox (guardar el evento en una tabla en la misma transacción del cambio) o leer el log de cambios de Postgres. Para este caso no hacen falta, por lo que sigue.

### Por qué los eventos alcanzan aquí: la fila es el registro durable
La clave del diseño está en `actualizar()`:

```ts
await this.repo.update(actual.sku, {
  ...cambios,
  ...(cambioElTexto && { embedding: null, embeddingHash: null, embeddingModelo: null }),
});
if (cambioElTexto) this.eventos.emit(EVENTO_TEXTO_CAMBIADO, { sku: actual.sku });
```

El texto nuevo y el `embedding = NULL` van en el mismo `UPDATE`. Una sola sentencia es atómica: nunca existe un instante con texto nuevo y vector viejo.

Ese NULL cumple el rol de un outbox implícito. Aunque el evento se pierda, la fila queda marcada como pendiente en la base, y `pendientes()` la va a encontrar en el próximo backfill. El evento es solo un aviso para hacerlo antes. Lo que garantiza la consistencia es la base.

El costo: mientras el vector está en NULL, el producto no aparece en `recomendar_productos` (la búsqueda filtra `embedding IS NOT NULL`). Sí aparece en `buscar_productos`, que busca por palabras. Unos segundos sin recomendación es mejor que una recomendación basada en una descripción que ya no existe.

### Cómo funciona `@nestjs/event-emitter` por dentro
`EventEmitterModule.forRoot()` crea una instancia de `EventEmitter2` (la librería `eventemitter2`) y la registra como provider global (`global: true` por defecto). Por eso `ProductosService` la puede inyectar sin importar el módulo.

Los listeners se registran en `onApplicationBootstrap()`. `EventSubscribersLoader` recorre todos los providers y controladores, busca métodos con metadata de `@OnEvent` y los suscribe. Consecuencia: si algo emite un evento antes de que termine el bootstrap (por ejemplo, en un `onModuleInit`), nadie lo escucha.

`emit()` es síncrono y no espera promesas. Llama a cada listener y retorna. Si el listener es `async`, su promesa queda corriendo sola.

`{ async: true }` va un paso más allá. `eventemitter2` envuelve el listener para ejecutarlo en un `setImmediate`. El `emit()` retorna sin haber empezado el trabajo, `actualizar()` hace el `porSku()` final y el `PATCH` responde. La vectorización empieza en una vuelta posterior del event loop.

Si quisieras el modelo síncrono con eventos, existe `emitAsync()`, que devuelve una promesa con los resultados de los listeners. Esperarla equivale a la opción 1.

### El orden importa: primero el `UPDATE`, después el evento
`repo.update()` corre fuera de una transacción explícita: cuando retorna, el cambio ya hizo commit. Recién ahí se emite el evento, así que el listener lee la fila ya actualizada.

Si algún día envuelves `actualizar()` en una transacción y emites *dentro* de ella, el listener podría correr antes del commit. Con el aislamiento por defecto de Postgres (`READ COMMITTED`), vería la fila vieja, con su vector del modelo actual. `sincronizar()` concluiría que no hay nada pendiente y no haría nada. El producto quedaría en NULL hasta el próximo backfill. Regla: emite después del commit.

### `sincronizar()` es idempotente
```ts
const producto = await this.pendientes().andWhere('p.sku = :sku', { sku }).getOne();
if (producto) await this.vectorizarYGuardar([producto]);
```

Vuelve a preguntar a la base si el producto sigue pendiente. Si el backfill llegó primero, o si llegan dos eventos para el mismo SKU, el segundo no encuentra nada y no paga. Esto es lo que permite pasar a una cola "al menos una vez" en el módulo 6 sin cambiar la lógica.

### Errores dentro del listener
Nest envuelve cada listener en un `try/catch`. Con `suppressErrors` en su valor por defecto (`true`), un error se registra con el logger `Event` y no se propaga. El `try/catch` de `alCambiarTexto()` es para dejar un mensaje con contexto: qué SKU falló y que queda pendiente.

### Comparar textos, no hashes
`actualizar()` decide con `textoParaEmbedding(actual) !== textoParaEmbedding(nuevo)`. Tiene los dos objetos en memoria, así que comparar los textos es exacto y gratis. No necesita leer `embedding_hash`, que además es `select: false` y no viene en `actual`.

Cambiar el precio deja el texto igual: no hay NULL, no hay evento y no hay costo. Cambiar el color sí cambia el texto (el color está en `textoParaEmbedding`).

### `crear()`, el 23505 y la carrera
```ts
if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505')
```

TypeORM envuelve el error del driver en `QueryFailedError`, y el código SQLSTATE de Postgres queda en `driverError.code`. `23505` es `unique_violation`.

Revisar antes con `existsBy()` deja una ventana: dos `POST` con `GOR-NEG-M` llegan a la vez, los dos ven "no existe" y los dos intentan insertar. Uno gana, el otro recibe un 500 genérico. Con el `catch`, la llave primaria decide y el perdedor recibe un 409 claro.

### Los schemas de Zod
`productoSchema` tiene `descripcion` con `.default('')` y `stock` con `.default(0)`. `cambiosSchema` sale de `camposProducto`, sin defaults, sin `sku` ni `stock`, y con `.partial()`.

La anécdota de la lección es real en zod 4: un `.partial()` sobre un campo con `.default('')` sigue aplicando el default. Lo comprobé con zod 4.6.7: `parse({})` devuelve `{ descripcion: '' }`. Un `PATCH` con solo `precioClp` habría borrado la descripción y, de paso, cambiado el texto y disparado una vectorización innecesaria.

`color` lleva `.toLowerCase()`: el test de la 5b.9 manda `"Negro"` y se guarda `negro`, igual que el resto del catálogo.

### La carrera que queda abierta
`sincronizar()` lee el producto, espera al proveedor y después guarda. Si en esa espera alguien edita la descripción, puede pasar esto:

1. El listener lee el texto A y llama al proveedor.
2. Un `PATCH` cambia el texto a B y pone el embedding en NULL.
3. El listener recibe el vector de A y lo guarda.

Queda el texto B con el vector de A, y el hash es el de A, así que nada lo marca como pendiente. El evento del paso 2 llega, `sincronizar()` ve que hay vector del modelo actual y no hace nada. La 6.3 lo cierra con escritura optimista: el `UPDATE` exige que el texto siga siendo el que se leyó.

### Errores típicos
- **Error de inyección que menciona `EventEmitter2`** al arrancar: falta `EventEmitterModule.forRoot()` en `AppModule`.
- **El evento se emite y no pasa nada**: el nombre no calza (por eso la constante `EVENTO_TEXTO_CAMBIADO`), o la clase del listener no está registrada como provider.
- **Un test que verifica el vector justo después del `PATCH` falla a veces**: el listener corre después. Usa `vi.waitFor` (5b.9).
- **Muchos 429 al importar productos en masa**: los eventos no tienen control de concurrencia. Para cargas masivas, inserta sin pasar por `crear()` y después corre el backfill por lotes (`npm run vectorizar`, 5b.6), o espera la cola del módulo 6.

### Para leer más
- https://docs.nestjs.com/techniques/events
- https://www.postgresql.org/docs/current/errcodes-appendix.html
- https://zod.dev/api
