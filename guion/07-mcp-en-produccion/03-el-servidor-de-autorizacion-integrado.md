# 7.3 El servidor de autorización integrado

> Módulo 7 · MCP en producción · 12 min · código: rama `modulo-07`

- **En pantalla:** la OAuth App en GitHub (callback `{PUBLIC_URL}/callback`) y `McpModule.registrar()` con `McpAuthModule.forRoot({ provider: GitHubOAuthProvider, ... })`. Las variables nuevas: `PUBLIC_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `JWT_SECRET`.
- **Decir sí o sí:** `McpAuthModule` solo tiene `forRoot` síncrono, así que se registra después de `ConfigModule.forRoot()` para leer el `.env` ya cargado. Sin `GITHUB_CLIENT_ID`, MCP queda abierto para desarrollo local, y lo dice al arrancar. El login lo hace GitHub; tu app nunca ve una contraseña.
