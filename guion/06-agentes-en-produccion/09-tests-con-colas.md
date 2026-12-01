# 6.9 Tests con colas

> Módulo 6 · Agentes en producción · 8 min · código: rama `modulo-06`

- **En pantalla:** `test/produccion.spec.ts`. Redis de tests en la db 1 (vaciada antes de cada test), `vi.waitFor` para esperar tareas y jobs, y el test donde el proveedor falla una vez y el reintento a los 2 s termina vectorizando. Después `npm test` con los 59 tests en verde.
- **Decir sí o sí:** los workers corren dentro de la app de test, igual que en desarrollo. En producción se pueden separar en otro proceso con el mismo código.
