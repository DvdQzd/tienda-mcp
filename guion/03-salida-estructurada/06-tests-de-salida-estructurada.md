# 3.6 Tests de salida estructurada

> Módulo 3 · Salida estructurada · 8 min · código: rama `modulo-03`

- **En pantalla:** `test/extraer.spec.ts` y `test/buscar.spec.ts`, con `MockLanguageModelV4` recibiendo un arreglo de respuestas (mala y después buena), y `npm test` con los 21 tests en verde.
- **Decir sí o sí:** el test verifica que la segunda llamada al modelo incluya su respuesta anterior y el pedido de corrección, y que el schema que recibe tenga solo los colores del catálogo.
