# 7.7 Preparar el deploy

> Módulo 7 · MCP en producción · 12 min · código: rama `modulo-07`

- **En pantalla:** `configurarApp()` (trust proxy, cookie-parser, shutdown hooks, estrategia MCP), compartida por `main.ts` y los tests. Después el `Dockerfile` en dos etapas, `GET /salud` y `OAUTH_STORE=postgres`.
- **Decir sí o sí:** detrás del proxy de la plataforma, sin `trust proxy` la app cree que la conexión es http y las cookies del login fallan; `PUBLIC_URL` tiene que ser la URL con `https`. Con el store en memoria, cada deploy obliga a todos a volver a conectar. Las migraciones corren al arrancar, así que el primer deploy crea las tablas solo.
