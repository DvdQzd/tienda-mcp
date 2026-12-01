# 8.9 Límites contra el abuso

> Módulo 8 · Observabilidad, evals y seguridad · 6 min · código: rama `modulo-08`

**Objetivo:** limitar cuántas preguntas por minuto acepta cada IP en los endpoints que llaman al modelo.

## Antes de grabar
- Código como quedó en 8.8. `docker compose up -d`.
- `.env` con `AI_PROVIDER=mock` (así los 21 requests no cuestan nada) y `PRESUPUESTO_TOKENS_DIARIO` vacío, para que el 429 venga del límite por IP y no del presupuesto.
- Archivos abiertos: `src/app.module.ts`, `src/configurar-app.ts`, `src/asistente/asistente.controller.ts`, `src/tareas/tareas.controller.ts` y `src/documentos/documentos.controller.ts`.

## En pantalla
1. Instalar:
   ```bash
   npm install @nestjs/throttler
   ```
2. **`src/config/env.ts`** y `.env.example`: `LIMITE_ASISTENTE_POR_MINUTO`, entero positivo, 20 por defecto, y `TRUST_PROXY`, entero desde 0, 1 por defecto.
3. **`app.module.ts`**: `ThrottlerModule.forRootAsync` con `ttl: 60_000`, `limit` desde el `.env` y ``generateKey: (_contexto, ip) => `ia:${ip}` ``: un solo contador por IP para todas las rutas con el guard. Sin `generateKey`, cada ruta tiene su propio contador y los límites se suman. Leer el comentario: los contadores viven en memoria.
4. **`configurar-app.ts`**: el `set('trust proxy', 1)` del módulo 7 pasa a `set('trust proxy', config.get('TRUST_PROXY'))`.
5. **`AsistenteController`**: `@UseGuards(ThrottlerGuard)` en la clase. Cubre `/asistente/preguntar`, `/stream`, `/buscar` y `/chat`.
6. **`TareasController`**: `@UseGuards(ThrottlerGuard)` en la clase (crear una tarea cuesta tokens) y `@SkipThrottle()` en `GET /asistente/tareas/:id`, porque consultar el estado no cuesta nada y el cliente lo hace seguido.
7. **`DocumentosController`**: `@UseGuards(ThrottlerGuard)` en `GET /documentos/buscar`. Es pública y cada búsqueda paga un embedding.
8. Levantar con `npm run start:dev` y lanzar 21 preguntas seguidas:
   ```bash
   for i in $(seq 1 21); do
     curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3000/asistente/preguntar \
       -H 'content-type: application/json' -d '{"pregunta":"hola"}'
   done
   ```
   Esperado: veinte `200` y un `429` al final. El guard corre antes que el controlador, así que el request 21 no llega al modelo.
9. Mostrar que el contador es uno solo: justo después, un `POST /asistente/chat` también responde `429`.

## Decir sí o sí
- Cada pregunta cuesta plata. El presupuesto diario (módulo 6) protege la billetera; el límite por IP evita que una sola persona se la coma toda.
- Por defecto el throttler cuenta por IP **y por ruta**: una IP podría hacer 20 por minuto a `/preguntar`, otras 20 a `/chat`, y así. Con `generateKey` todo lo que usa el modelo comparte un solo contador por IP.
- Detrás de un proxy funciona gracias al `trust proxy`: la IP sale de `X-Forwarded-For`. `TRUST_PROXY=1` supone que hay exactamente un proxy delante, como en las plataformas de deploy. Si la app queda expuesta directo a internet, usa `TRUST_PROXY=0`: si no, cualquiera puede mandar su propio `X-Forwarded-For` y saltarse el límite.
- Los contadores están en memoria: con varias instancias cada una cuenta por separado, y para compartirlos hay que guardarlos en Redis.

## Cierre
- `npx tsc --noEmit` sin errores y el `429` en la pregunta 21.
- En la última lección revisamos los tests del módulo y un bug antiguo que destaparon las trazas.
