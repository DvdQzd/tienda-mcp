# 5b.2 Qué vectorizar y qué no

> Módulo 5b · Vectorizar tu base de datos existente · 8 min · código: rama `modulo-05b`

- **En pantalla:** `textoParaEmbedding()`, que arma "Polerón polar (poleron, color azul). Abriga sin abultar…".
- **Decir sí o sí:** precio, stock y talla quedan fuera: cambian seguido, no tienen "significado" y se filtran mejor con SQL. Si vectorizaras el stock, cada venta obligaría a pagar un embedding nuevo.
