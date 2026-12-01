# 7.6 Resources y prompts

> Módulo 7 · MCP en producción · 10 min · código: rama `modulo-07`

- **En pantalla:** el resource `politica://{slug}` y el prompt `responder_cliente`. Después, el intento de leer `politica://../../.env`, bloqueado por la validación del slug.
- **Decir sí o sí:** quien decide es lo que distingue las tres capacidades: una tool la elige el modelo, un resource lo adjunta el usuario o la app, y un prompt lo elige el usuario desde el menú del cliente. Cualquier parámetro que termina en una ruta de archivo se valida antes de usarlo. Los errores que el cliente debe ver se lanzan con `RpcException`; un `Error` común llega como "Internal server error".
