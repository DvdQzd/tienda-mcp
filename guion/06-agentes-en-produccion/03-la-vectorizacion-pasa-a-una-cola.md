# 6.3 La vectorización pasa a una cola

> Módulo 6 · Agentes en producción · 12 min · código: rama `modulo-06`

- **En pantalla:** el `@OnEvent` del 5b, que ahora solo hace `cola.add()`, y `ProcesadorVectorizacion` (`WorkerHost`). Las opciones del job: `attempts: 5`, backoff exponencial de 2 s y `deduplication` con `keepLastIfActive`. Después, la escritura optimista: el `UPDATE` solo aplica si el texto sigue siendo el que se vectorizó.
- **Decir sí o sí:** tres ediciones seguidas del mismo producto generan un solo job. Si llega una edición mientras el job corre, se agenda otro al terminar. Y si el texto cambió mientras se esperaba al proveedor, ese vector se descarta: describe algo que ya no existe. Si se agotan los reintentos, el producto queda pendiente y el backfill del 5b lo arregla.
