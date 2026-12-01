# 5b.9 Tests de vectorización

> Módulo 5b · Vectorizar tu base de datos existente · 8 min · código: rama `modulo-05b`

- **En pantalla:** `test/vectorizacion.spec.ts`, con un modelo de embeddings espía que cuenta llamadas y falla a pedido, y `vi.waitFor` para esperar el evento de sincronización. Después `npm test` con los 50 tests en verde.
- **Decir sí o sí:** se prueba que la segunda corrida del backfill no llama al proveedor, que una caída a la mitad se recupera y que un cambio de precio no gasta tokens. Esos son los bugs que cuestan plata en producción.
