# 8.9 Límites contra el abuso

> Módulo 8 · Observabilidad, evals y seguridad · 6 min · código: rama `modulo-08`

- **En pantalla:** `ThrottlerModule` en `app.module.ts`, `@UseGuards(ThrottlerGuard)` en el asistente, `@SkipThrottle()` en el GET de tareas y 21 `curl` seguidos, con el último en 429.
- **Decir sí o sí:** cada pregunta cuesta plata. El presupuesto diario (módulo 6) protege la billetera; el límite por IP evita que una sola persona se lo coma todo. Detrás de un proxy funciona gracias al `trust proxy` del módulo 7. Los contadores están en memoria: con varias instancias hace falta guardarlos en Redis.
