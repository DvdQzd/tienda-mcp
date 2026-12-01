# 7.2 Cómo se autentica un cliente MCP

> Módulo 7 · MCP en producción · 10 min · código: rama `modulo-07`

- **En pantalla:** el diagrama del flujo, recorrido con `curl`: `POST /mcp` sin token devuelve 401 con el header `WWW-Authenticate`, después la metadata en `/.well-known/...`, el registro en `/register` y `/authorize` redirigiendo a GitHub.
- **Decir sí o sí:** Claude no necesita que le configures un client\_id: se registra solo (registro dinámico) y usa PKCE. El token va dirigido a este servidor (`aud` = la URL de `/mcp`): un token emitido para otro servidor no sirve aquí.
