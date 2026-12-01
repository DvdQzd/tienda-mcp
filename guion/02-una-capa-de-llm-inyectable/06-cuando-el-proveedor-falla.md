# 2.6 Cuando el proveedor falla

> Módulo 2 · Una capa de LLM inyectable · 10 min · código: rama `modulo-02`

- **En pantalla:** primero el problema. Con una API key falsa, `/preguntar` devuelve un 500 genérico, y la versión simple del streaming (`pipeTextStreamToResponse`) responde **200 con el cuerpo vacío**, sin ningún error. Después, `LlmErrorFilter` y el loop de 2.5.
- **Decir sí o sí:** tras agotar los reintentos, el AI SDK envuelve el error en un `RetryError`, así que hay que mirar `lastError`. Una key inválida es un problema nuestro con el proveedor, por eso es 502 y no 401. Si el streaming ya empezó, solo queda cerrar la conexión.
