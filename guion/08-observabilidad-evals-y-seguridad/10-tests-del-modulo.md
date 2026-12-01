# 8.10 Tests del módulo

> Módulo 8 · Observabilidad, evals y seguridad · 8 min · código: rama `modulo-08`

- **En pantalla:** `observabilidad.spec.ts`, `seguridad.spec.ts` y `evals.spec.ts`, y `npm test` con los 96 tests en verde. Contar la condición de carrera que apareció en `TareasService.estado()`.
- **Decir sí o sí:** los tests verifican el mecanismo con modelos falsos; los evals miden la calidad con modelos reales. Se necesitan los dos. Sobre la carrera: al agregar trazas cambiaron los tiempos y un test empezó a fallar. El bug existía desde el módulo 6 (se leía el job antes que su estado) y se arregló leyendo primero el estado.
