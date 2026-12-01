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
