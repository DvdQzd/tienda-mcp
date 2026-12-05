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
   Esperado: veinte `200` y un `429` al final, con el mensaje «Demasiadas peticiones desde tu IP. Espera un minuto y vuelve a intentarlo.» (para verlo, repetir el último `curl` sin `-o /dev/null`). El guard corre antes que el controlador, así que el request 21 no llega al modelo.
9. Mostrar que el contador es uno solo: justo después, un `POST /asistente/chat` también responde `429`.

## Decir sí o sí
- Cada pregunta cuesta plata. El presupuesto diario (módulo 6) protege la billetera; el límite por IP evita que una sola persona se la coma toda.
- Por defecto el throttler cuenta por IP **y por ruta**: una IP podría hacer 20 por minuto a `/preguntar`, otras 20 a `/chat`, y así. Con `generateKey` todo lo que usa el modelo comparte un solo contador por IP.
- Detrás de un proxy funciona gracias al `trust proxy`: la IP sale de `X-Forwarded-For`. `TRUST_PROXY=1` supone que hay exactamente un proxy delante, como en las plataformas de deploy. Si la app queda expuesta directo a internet, usa `TRUST_PROXY=0`: si no, cualquiera puede mandar su propio `X-Forwarded-For` y saltarse el límite.
- Los contadores están en memoria: con varias instancias cada una cuenta por separado, y para compartirlos hay que guardarlos en Redis.

## Cierre
- `npx tsc --noEmit` sin errores y el `429` en la pregunta 21.
- En la última lección revisamos los tests del módulo y un bug antiguo que destaparon las trazas.

## A fondo

### Qué cuenta el throttler y dónde lo guarda
En cada request a una ruta con `ThrottlerGuard`, el guard de `@nestjs/throttler` 6.8 hace tres cosas:
1. **Identifica al cliente** con `getTracker`. Por defecto es `req.ip` normalizada: una IPv4 queda tal cual; una IPv6 se agrupa por su prefijo `/64`, porque una sola conexión doméstica suele tener un `/64` completo y podría rotar direcciones para saltarse el límite.
2. **Arma la llave** con `generateKey`. Por defecto es un hash de `<Clase>-<método>-<throttler>-<tracker>`: un contador por IP **y por handler**. El proyecto lo reemplaza por ``(_contexto, ip) => `ia:${ip}` ``, que ignora la ruta: todas las rutas con el guard comparten `ia:203.0.113.7`.
3. **Incrementa el contador** en el storage. El storage por defecto (`ThrottlerStorageService`) es un `Map` en memoria del proceso.

### La ventana: un registro por request, más un bloqueo
Leyendo el código de `ThrottlerStorageService`, no es una ventana fija "del minuto 12:00 al 12:01". Funciona así:
- Cada request aceptado guarda su propia hora de vencimiento: ahora más `ttl` (60.000 ms). El contador es la cantidad de requests que todavía no vencen. Es una ventana deslizante.
- Cuando un request deja el contador sobre `limit`, la llave queda **bloqueada** durante `blockDuration`. Si no lo configuras, `blockDuration` vale lo mismo que `ttl`.
- Mientras está bloqueada, cada request recibe `429` y no suma. Al vencer el bloqueo, el contador vuelve a 0.

Ejemplo con `LIMITE_ASISTENTE_POR_MINUTO=20`: haces 20 preguntas entre el segundo 0 y el 10. La 21 llega en el segundo 15: queda bloqueado hasta el segundo 75. Sin el bloqueo, en el segundo 60 vencería la primera pregunta y tendrías un cupo libre.

En las respuestas aceptadas, el guard agrega los headers `X-RateLimit-Limit`, `X-RateLimit-Remaining` y `X-RateLimit-Reset`. En el `429` agrega `Retry-After` con los segundos que faltan. El `429` es una `ThrottlerException`. Por defecto su mensaje viene en inglés; el proyecto lo cambia con la opción `errorMessage` de `ThrottlerModule.forRootAsync`, así que responde «Demasiadas peticiones desde tu IP. Espera un minuto y vuelve a intentarlo.», en español como el resto de la API.

### El guard en el ciclo de un request de Nest
El orden es: middlewares (aquí, `middlewareContexto` y `cookieParser`) → guards → interceptors → pipes → controlador. Consecuencias:
- El `429` sale antes de que se llame al modelo: por eso el test comprueba `doGenerateCalls` con largo 20 después de 21 requests.
- Un request con body inválido también cuenta: el guard corre antes que `ZodValidationPipe`. Lo mismo un request que después termina en `403`.
- `@SkipThrottle()` deja metadata en el handler; el guard la lee con el `Reflector` y deja pasar sin contar. El test lo confirma: después del `429`, `GET /asistente/tareas/no-existe` responde `404`, no `429`.

`ThrottlerModule.forRootAsync` registra opciones y storage, pero no aplica el límite solo. Se activa donde pones `@UseGuards(ThrottlerGuard)`. La alternativa es registrarlo global con el token `APP_GUARD` y excluir rutas con `@SkipThrottle()`. Aquí se eligió lo explícito porque solo importa limitar lo que cuesta plata.

### La IP detrás de un proxy: `trust proxy` y `TRUST_PROXY`
En Railway, Render o Fly, tu app no recibe la conexión del cliente sino la del proxy de la plataforma. `req.socket.remoteAddress` es la IP del proxy. El proxy agrega la IP real al header `X-Forwarded-For`; si ya venía uno, la suma al final: `X-Forwarded-For: <lo que mandó el cliente>, <IP que vio el proxy>`.

Con `app.set('trust proxy', n)` y un número, Express arma la lista `[socket, ...X-Forwarded-For de derecha a izquierda]`, confía en las primeras `n` direcciones y usa como `req.ip` la siguiente.

Con un cliente `198.51.100.9` que manda un `X-Forwarded-For: 1.2.3.4` falso:
- **Un proxy y `TRUST_PROXY=1`**: el header llega como `1.2.3.4, 198.51.100.9`. La lista es `[proxy, 198.51.100.9, 1.2.3.4]`. Se confía en el proxy y `req.ip` es `198.51.100.9`. La mentira se ignora.
- **Sin proxy y `TRUST_PROXY=1`**: la lista es `[198.51.100.9, 1.2.3.4]`. Express confía en el cliente como si fuera un proxy y `req.ip` es `1.2.3.4`. Cambiando el header en cada request, el cliente tiene cupo infinito.
- **Sin proxy y `TRUST_PROXY=0`**: `req.ip` es la dirección del socket. Correcto.
- **Un proxy y `TRUST_PROXY=0`**: `req.ip` es la IP del proxy para **todos** los clientes. Todo el sitio comparte un solo contador de 20 por minuto.

Por eso es una variable y no un número fijo en el código: el valor correcto depende de cuántos proxies hay delante, y equivocarse en cualquier dirección rompe el límite.

### Límites de este diseño
- **Memoria por instancia.** Con tres instancias, cada una cuenta por separado: en la práctica, hasta 60 por minuto. Y un reinicio borra los contadores. Para compartirlos, se implementa la interfaz `ThrottlerStorage` sobre Redis y se pasa en la opción `storage`; la documentación de Nest apunta a un paquete de la comunidad.
- **IP no es persona.** Una oficina o una universidad detrás de un NAT comparten IP. Un atacante con muchas IP no se frena. Para usuarios autenticados conviene limitar por usuario con un `getTracker` propio.
- **No reemplaza al presupuesto.** El límite por IP frena a una persona; `PRESUPUESTO_TOKENS_DIARIO` (módulo 6) frena el gasto total.

### Errores típicos
- **Todo responde `429` después de probar**: espera el bloqueo (unos 60 s; mira `Retry-After`) o reinicia el servidor, que vacía la memoria.
- **En producción, todos los usuarios reciben `429` a la vez**: `TRUST_PROXY=0` detrás de un proxy. Revisa `req.ip` en un log.
- **No sabes si el `429` viene del límite por IP o del presupuesto**: el del throttler trae `Retry-After` y el mensaje sobre tu IP.

### Para leer más
- https://docs.nestjs.com/security/rate-limiting
- https://expressjs.com/en/guide/behind-proxies.html
