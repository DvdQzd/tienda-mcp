# Módulo 5b · Vectorizar tu base de datos existente

Al terminar, los 59 productos del catálogo tienen embedding, se vectorizan por lotes sin detener la tienda, se mantienen al día cuando alguien los edita, y el asistente recomienda por necesidad ("algo abrigado para el sur") con filtros exactos de talla, precio y stock. Código final: rama `modulo-05b`, con 50 tests pasando. Duración total: unos 75 minutos.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [5b.1 Una base que ya existe](01-una-base-que-ya-existe.md) | 6 min | Entender por qué no se puede "empezar de cero" |
| [5b.2 Qué vectorizar y qué no](02-que-vectorizar-y-que-no.md) | 8 min | Elegir el texto que describe al producto |
| [5b.3 La migración](03-la-migracion.md) | 8 min | Agregar columnas sin romper lo que ya funciona |
| [5b.4 Backfill por lotes](04-backfill-por-lotes.md) | 12 min | Vectorizar todo lo pendiente, de forma reanudable |
| [5b.5 Mantenerlo al día](05-mantenerlo-al-dia.md) | 10 min | Re-vectorizar solo cuando cambia el texto |
| [5b.6 Cambiar de modelo](06-cambiar-de-modelo.md) | 6 min | Saber con qué modelo se generó cada vector |
| [5b.7 Búsqueda híbrida](07-busqueda-hibrida.md) | 10 min | SQL para lo exacto, pgvector para el significado |
| [5b.8 Recomendar en el asistente](08-recomendar-en-el-asistente.md) | 8 min | La herramienta `recomendar_productos` |
| [5b.9 Tests de vectorización](09-tests-de-vectorizacion.md) | 8 min | Contar llamadas, simular caídas y esperar eventos |
