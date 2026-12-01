# 9.9 Evals y red team del agente

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

- **En pantalla:** los casos `pv-` y `rt-pv-` en `casos.ts` (con `agente: 'postventa'`), `npm run evals -- --solo=pv-` y `--solo=rt-pv-`. Después `npm run evals -- --juez` con un modelo real y `/observabilidad/resumen` mostrando las llamadas de `POST /postventa/chat`.
- **Decir sí o sí:** los casos de red team de este agente pasan aunque el modelo caiga, porque los protege el código (la verificación del correo y la falta de una herramienta para aprobar). Los de calidad, como explicar bien la política, dependen del modelo y del prompt: son los que hay que mirar cada vez que cambia uno de los dos.
