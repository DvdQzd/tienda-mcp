# 8.6 Un modelo que evalúa a otro

> Módulo 8 · Observabilidad, evals y seguridad · 8 min · código: rama `modulo-08`

- **En pantalla:** `juez.ts` y `npm run evals -- --juez` con un caso que falla y la razón que da el juez.
- **Decir sí o sí:** hay cosas que una regla no puede revisar (¿se inventó un descuento?). El juez es otro llamado al modelo con un criterio concreto. También se equivoca, así que sirve para comparar versiones, no como verdad absoluta: conviene usar un modelo distinto o más capaz que el evaluado y revisar a mano algunos veredictos. Con el mock no tiene sentido y el script lo desactiva.
