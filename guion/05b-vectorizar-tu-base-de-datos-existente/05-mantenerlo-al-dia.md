# 5b.5 Mantenerlo al día

> Módulo 5b · Vectorizar tu base de datos existente · 10 min · código: rama `modulo-05b`

- **En pantalla:** `ProductosService.actualizar()`, que compara el texto antes y después. Si cambió, pone el embedding en NULL en el mismo UPDATE y emite `producto.texto-cambiado`; el listener (`@OnEvent`) calcula el vector nuevo. Demo: un cambio de precio no llama al modelo; un cambio de descripción sí.
- **Decir sí o sí:** nunca debe quedar un vector que describe otra cosa: es preferible "sin vector por unos segundos" a un vector equivocado. Por ahora el evento corre en el mismo proceso y sin reintentos; si falla, el producto queda pendiente y el próximo backfill lo arregla. El módulo 6 lo pasa a una cola. Anécdota útil: al principio el PATCH de precio borraba la descripción, porque el schema de Zod tenía `.default('')` y `.partial()` lo mantiene. Los defaults van solo en el schema de creación.
