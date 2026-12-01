# 8.5 Evals: casos que sabemos juzgar

> Módulo 8 · Observabilidad, evals y seguridad · 12 min · código: rama `modulo-08`

- **En pantalla:** `src/evals/casos.ts`, `revisar.ts` y `npm run evals` con la tabla en consola. Primero con el mock (7 de 17), después con un modelo real.
- **Decir sí o sí:** un eval es un caso con una respuesta que sabemos juzgar. Se parte por lo barato y determinista (¿se encontró el documento correcto?, ¿los filtros son exactos?) y el agente completo va al final. Los evals corren contra los mismos services que la API: si cambias un prompt, mides ese cambio. Cada corrida queda en un JSON para comparar, y con `--umbral` sirve en CI.
