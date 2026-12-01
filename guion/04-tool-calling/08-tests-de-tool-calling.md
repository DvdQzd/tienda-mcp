# 4.8 Tests de tool calling

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

- **En pantalla:** `test/herramientas.spec.ts`, con el mock devolviendo `tool-call` en vez de texto, y `npm test` con los 31 tests en verde.
- **Decir sí o sí:** se prueba el camino feliz, el SKU equivocado que se corrige, el loop infinito cortado y los permisos con y sin clave, sin gastar un solo token.
