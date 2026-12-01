# 1.5 Configuración que no se rompe

> Módulo 1 · Cuándo usar IA en un backend · 10 min · código: rama `modulo-01`

- **En pantalla:** `src/config/env.ts`, `ConfigModule.forRoot({ isGlobal: true, validate: validarEnv })` y el `.env.example`. Demo en vivo: `AI_PROVIDER=anthropic npm run start:dev` sin modelo ni key, y la app no levanta con un error que dice exactamente qué falta.
- **Decir sí o sí:** el mismo Zod que valida la configuración va a validar los bodies y las tools; una variable vacía en el `.env` cuenta como faltante; por defecto el proveedor es `mock`, así que el proyecto corre sin API key.
