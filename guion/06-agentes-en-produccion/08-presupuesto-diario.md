# 6.8 Presupuesto diario

> Módulo 6 · Agentes en producción · 10 min · código: rama `modulo-06`

**Objetivo:** contar los tokens del día y responder `429` sin llamar al modelo cuando se llega al tope.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.7. La tabla `uso_diario` ya existe: la creó la migración de la 6.6.
- `docker compose up -d` y `npm run start:dev`.
- `.env` con `AI_PROVIDER=mock` (sirve igual: el mock informa tokens aproximados).
- Abiertos: `src/config/env.ts`, `src/llm/llm.service.ts` y `src/tareas/tareas.controller.ts`.

## En pantalla
1. `env.ts`: `PRESUPUESTO_TOKENS_DIARIO` como entero positivo opcional, con un `z.preprocess` que convierte `''` en `undefined`. Así, si en el `.env` queda `PRESUPUESTO_TOKENS_DIARIO=` vacío, significa "sin tope" y no falla la validación. Agregarla a `.env.example`.
2. Crear `src/llm/uso.service.ts`:
   - `PresupuestoAgotadoError extends HttpException` con status `429`.
   - `hoy()`: `SELECT ... FROM uso_diario WHERE fecha = current_date`.
   - `verificar()`: sin presupuesto configurado no hace nada. Si el total del día llega al tope, lanza el error.
   - `registrar(uso)`: un solo UPSERT, `INSERT ... ON CONFLICT (fecha) DO UPDATE SET tokens_entrada = uso_diario.tokens_entrada + EXCLUDED.tokens_entrada, ...`. Si el uso viene en cero, no escribe.
3. `llm.module.ts`: agregar `UsoService` a `providers` y `exports`.
4. `llm.service.ts`: inyectar `@Optional() private readonly uso?: UsoService`. En `generar`, `transmitir`, `conversar` y en cada intento de `extraer` va `await this.uso?.verificar()` antes de llamar al modelo y `await this.uso?.registrar(...)` después (en `transmitir`, dentro de `onEnd`).
5. `transmitir` ahora es `async`. En `asistente.controller.ts` (`/stream`) va `const resultado = await this.llm.transmitir(...)`. Sin ese `await`, no compila.
6. `tareas.controller.ts`: inyectar `UsoService` y llamar `await this.uso.verificar()` antes de encolar.
7. Zona horaria de Postgres (el contenedor viene en UTC):
   ```bash
   docker compose exec db psql -U postgres -c "ALTER DATABASE tienda SET timezone TO 'America/Santiago'"
   ```
   Reiniciar la app para que las conexiones nuevas tomen la zona.
8. Demo: poner `PRESUPUESTO_TOKENS_DIARIO=100000` en el `.env`, reiniciar y simular un día gastado:
   ```bash
   docker compose exec db psql -U postgres tienda -c \
     "INSERT INTO uso_diario VALUES (current_date, 100000, 0) ON CONFLICT (fecha) DO UPDATE SET tokens_entrada = 100000"
   curl -i -X POST localhost:3000/asistente/chat -H 'content-type: application/json' -d '{"pregunta":"hola"}'
   # → 429 "Se agotó el presupuesto diario del asistente (100000 tokens). Vuelve mañana."
   curl -i -X POST localhost:3000/asistente/tareas -H 'content-type: application/json' -d '{"pregunta":"hola"}'
   # → 429 también
   ```
   Al terminar, borrar la fila (`DELETE FROM uso_diario WHERE fecha = current_date`) o dejar la variable vacía.

## Decir sí o sí
- Se verifica antes y se registra después, con los tokens que reporta el proveedor.
- El UPSERT es atómico: dos requests al mismo tiempo no se pisan el contador.
- Es un tope blando. Se revisa una vez antes de cada llamada (una tarea de 10 pasos se revisa solo al principio), y varias requests simultáneas pueden pasar el control juntas. Se puede pasar un poco del tope, pero sirve para cuidar la billetera.
- Solo cuenta el modelo de lenguaje: los embeddings no pasan por `UsoService`.
- `UsoService` es `@Optional()` en `LlmService` para seguir probándolo sin base de datos: los tests de `llm.service.spec.ts` lo crean con `new LlmService(modelo)`.
- Las tareas se verifican al encolar, para no encolar trabajo que igual se va a rechazar. El worker vuelve a verificar al llamar al modelo.
- La fecha es la del servidor de Postgres (`current_date`). Sin configurar la zona horaria, el día cambiaría a las 20:00 o 21:00 de Chile.

## Cierre
- `npm run build` compila. Con el día gastado, el chat y las tareas responden `429`. Sin tope, `SELECT * FROM uso_diario` muestra cómo suben los tokens con cada pregunta.
- "Falta probar todo esto sin depender de la suerte con los tiempos de las colas. Eso viene en la última lección."
