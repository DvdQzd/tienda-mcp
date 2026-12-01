# 7.9 Tests de auth sin GitHub

> Módulo 7 · MCP en producción · 8 min · código: rama `modulo-07`

- **En pantalla:** `test/mcp-produccion.spec.ts`. `JwtTokenService.generateTokenPair()` emite el token que entregaría el login, un cliente MCP real se conecta a la app con `app.listen(0)`, y se prueban los 401, la audiencia, los roles, el resource y el prompt. Después `npm test` con los 68 tests en verde.
- **Decir sí o sí:** el login con GitHub es lo único que no se prueba automáticamente; todo lo que pasa después de tener un token, sí.
