# 8.2 Una traza por llamada al modelo

> Módulo 8 · Observabilidad, evals y seguridad · 12 min · código: rama `modulo-08`

- **En pantalla:** la migración de `trazas_llm`, `contexto.ts` con `AsyncLocalStorage` y el middleware que pone `x-request-id`, y `iniciarTraza()` en `LlmService`. Demo: una pregunta con `curl -i`, el header en la respuesta y `GET /observabilidad/llamadas?requestId=…` mostrando la fila con herramientas, tokens y duración.
- **Decir sí o sí:** como todo pasa por `LlmService` (módulo 2), basta con instrumentar un solo lugar. Guardar la traza nunca debe romper la respuesta: si el insert falla, se registra en el log y la respuesta sigue. Las tareas usan `tarea:<id>` como request id porque no nacen de un request HTTP.
