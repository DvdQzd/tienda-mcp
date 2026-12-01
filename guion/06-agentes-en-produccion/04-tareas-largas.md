# 6.4 Tareas largas

> Módulo 6 · Agentes en producción · 12 min · código: rama `modulo-06`

- **En pantalla:** `POST /asistente/tareas` respondiendo `202` con un id, `ProcesadorTareas` con `concurrency: 2`, y `GET /asistente/tareas/:id` mostrando los pasos a medida que el agente los da (con `onStepEnd` y `job.updateProgress`). Demo: "revisa el stock bajo y arma un resumen para reponer".
- **Decir sí o sí:** la concurrencia es la perilla para no pasarse de los límites del proveedor. La tarea tiene más margen que el chat (10 pasos, 2 minutos) porque nadie está mirando la pantalla. Los resultados se guardan un día y después expiran. El permiso de escritura se decide en la API al encolar, nunca en el worker.
