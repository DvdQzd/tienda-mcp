# 9.4 La política la decide el código

> Módulo 9 · Proyecto final: agente de postventa · 12 min · código: rama `modulo-09`

- **En pantalla:** `reglas.ts` al lado de `cambios-y-devoluciones.md`, y los tests con `it.each` en los bordes: 10 y 11 días, 30 y 31, oferta y falla.
- **Decir sí o sí:** el modelo explica la política y el código decide si corresponde: una respuesta convincente nunca aprueba una devolución fuera de plazo. "Hoy" es la fecha de Chile y no la del servidor, que en la nube suele estar en UTC: de noche, esa diferencia cambia el resultado. Una falla no se puede verificar en el código; por eso la decisión final la toma el equipo, que pide la foto.
