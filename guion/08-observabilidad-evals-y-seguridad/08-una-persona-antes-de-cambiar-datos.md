# 8.8 Una persona antes de cambiar datos

> Módulo 8 · Observabilidad, evals y seguridad · 12 min · código: rama `modulo-08`

- **En pantalla:** `toolApproval: { ajustar_stock: 'user-approval' }` en `AsistenteService`, la respuesta con `estado: esperando_aprobacion` y `pendientes`, y el POST con la aprobación. Después, el worker de tareas con `type: 'denied'` y su motivo.
- **Decir sí o sí:** el modelo propone y una persona decide. La aprobación exige la clave del equipo y sirve una sola vez: sin eso, repetir el POST sumaría el stock dos veces. Cuando nadie está mirando, como en una tarea en segundo plano, la herramienta se rechaza sola y el modelo recibe el motivo para contarlo. El mock siempre llama a la primera herramienta, así que esta demo se graba con un modelo real.
