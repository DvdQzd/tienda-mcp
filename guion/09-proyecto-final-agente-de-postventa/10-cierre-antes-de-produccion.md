# 9.10 Cierre: antes de producción

> Módulo 9 · Proyecto final: agente de postventa · 6 min · código: rama `modulo-09`

**Objetivo:** cerrar el proyecto con la suite completa en verde, una lista de verificación para producción y el patrón que se lleva a otros dominios.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.9 (igual a la rama `modulo-09`), con `docker compose up -d`.
- Abiertos: el `README.md` del repo (sección «Proyecto final: agente de postventa») y el diagrama del README de este módulo.

## En pantalla
1. La sección «Proyecto final: agente de postventa» del `README.md`: los tres endpoints, las herramientas MCP y el `curl` de ejemplo. Si la vas escribiendo en el video, que quede igual a la de `modulo-09`.
2. La suite completa:
   ```bash
   npm test
   ```
   Resultado: 130 tests en verde (107 de los módulos anteriores y 23 de `test/postventa.spec.ts`).
3. La lista de verificación, punto por punto:
   - Variables de entorno completas y precios del modelo configurados (`PRECIO_ENTRADA_USD_MILLON`, `PRECIO_SALIDA_USD_MILLON`). `TRUST_PROXY` según haya o no un proxy delante.
   - OAuth con `OAUTH_STORE=postgres` y `EQUIPO_GITHUB` con las personas correctas.
   - `PRESUPUESTO_TOKENS_DIARIO` y `LIMITE_ASISTENTE_POR_MINUTO` (también aplica a `/postventa/chat`).
   - Evals sobre el umbral con el modelo elegido (`npm run evals -- --umbral=0.8`).
   - Decidir cuánto tiempo se guardan las trazas y las conversaciones: hoy no se borran solas.
   - Un proveedor de correo real detrás de la bandeja de salida, guardando si cada correo se envió.
   - `SEMBRAR_DATOS_DEMO=false` en producción: los productos y pedidos de demo (con números y correos que salen en este curso) no se cargan.
4. Volver al diagrama del módulo para cerrar.

## Decir sí o sí
- El mismo patrón sirve para cualquier dominio: herramientas pequeñas, verificación y reglas en el código, una persona donde hay riesgo, avisos con plantillas y medir siempre.
- El modelo conversa; el código y una persona deciden.
- El límite por IP cuenta en la memoria de cada instancia: con dos copias de la app, el límite real se duplica.
- Hay gasto que no queda en `uso_diario` ni en las trazas: streams cortados, pasos antes de un error y embeddings. Compáralo con la factura del proveedor.
- Ese es el cierre del curso.

## Cierre
- `npm test` con 130 tests en verde: el código queda igual a la rama `modulo-09`.
- «Con esto tienes un backend con IA que puedes defender frente a tu equipo: qué hace el modelo, qué decide el código y cómo lo mides».

## A fondo

### La lista de verificación, explicada
Cada punto de la lista evita un problema concreto. Conviene saber cuál.

- **`PRECIO_ENTRADA_USD_MILLON` y `PRECIO_SALIDA_USD_MILLON`.** Sin precio, `trazas_llm` guarda tokens pero no costo, y no sabes cuánto te cuesta cada conversación de postventa. Cópialos de la página de precios del proveedor para el `AI_MODEL` que uses.
- **`TRUST_PROXY`.** El límite por IP lee la IP del cliente. Detrás de un proxy (la plataforma de deploy), la IP real viene en el header `X-Forwarded-For`. Con `1`, Express confía en un proxy. Si la app queda expuesta directo a internet con `1`, cualquiera puede inventar ese header, cambiar de IP en cada request y saltarse el límite. Ahí va `0`.
- **`OAUTH_STORE=postgres`.** Con `memoria`, los clientes OAuth registrados y los perfiles se pierden al reiniciar. Después de cada deploy, lo más probable es que el equipo tenga que volver a conectar Claude. Y con dos instancias, cada una tendría su propia memoria.
- **`EQUIPO_GITHUB`.** Es la lista de quién puede aprobar devoluciones. Revísala cuando alguien entra o sale del equipo; el cambio aplica al reiniciar la app.
- **`PRESUPUESTO_TOKENS_DIARIO` y `LIMITE_ASISTENTE_POR_MINUTO`.** El chat de postventa es público: sin tope, un bot puede gastar tu cuenta del proveedor en una noche.
- **Evals sobre el umbral.** `npm run evals -- --umbral=0.8` termina con código 1 bajo el 80%. Corrélo antes de cambiar de modelo o de prompt, no solo una vez.
- **Retención de trazas y conversaciones.** `mensajes` guarda lo que escriben los clientes, incluidos correos y números de pedido. Hoy no se borra nada. Decide un plazo y un proceso que borre lo antiguo.
- **Proveedor de correo real.** Ver más abajo.
- **`SEMBRAR_DATOS_DEMO=false`.** Los pedidos `TM-1001` a `TM-1004` y sus correos están publicados en este curso. En producción, cualquiera podría consultarlos.

### Lo que ya aguanta varias instancias, y lo que no
Si mañana corres dos copias de la app detrás de un balanceador, estas reglas siguen funcionando porque viven en Postgres o en Redis, no en memoria:

- Una sola solicitud pendiente por pedido: el índice único parcial.
- Una sola resolución por solicitud: el `UPDATE ... WHERE estado = 'pendiente'`.
- Un solo job por aviso: el `jobId` fijo.
- Un solo correo por aviso: `referencia` única en `notificaciones`.
- El relevo: corre en cada instancia, y las tres reglas anteriores lo hacen inofensivo.

Lo que **no** se comparte es el contador del `ThrottlerGuard`. Va en su propia sección.

### El límite por IP con varias instancias
`ThrottlerModule.forRootAsync` en `app.module.ts` no pasa la opción `storage`. Sin ella, Nest usa `ThrottlerStorageService`, un `Map` en la memoria del proceso (lección 8.9). Con dos instancias detrás de un balanceador, cada IP tiene `LIMITE_ASISTENTE_POR_MINUTO` (20 por defecto) **en cada una**: hasta 40 por minuto. Con cinco instancias, hasta 100. Y cada deploy o reinicio deja los contadores en cero.

Para un límite global, el contador tiene que vivir en un lugar compartido. `@nestjs/throttler` 6 lo permite con la opción `storage`. Recibe cualquier objeto que implemente `ThrottlerStorage`, una interfaz de un solo método:

```ts
// node_modules/@nestjs/throttler/dist/throttler-storage.interface.d.ts (6.8.0)
increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerStorageRecord>;
// ThrottlerStorageRecord = { totalHits, timeToExpire, isBlocked, timeToBlockExpire }
```

La `key` sigue saliendo del `generateKey` del proyecto (`ia:${ip}`), así que todas las instancias sumarían en el mismo contador.

La documentación de Nest apunta a un paquete de la comunidad para Redis: `@nest-lab/throttler-storage-redis`, del repositorio `jmcdo29/nest-lab`. Lo revisé en npm el 5 de diciembre de 2026, sin instalarlo:

- La última versión es la 1.2.0, publicada en febrero de 2026.
- Pide `@nestjs/throttler >=6.0.0` e `ioredis >=5.0.0`. El proyecto ya tiene `ioredis` 5 por BullMQ.
- Su `peerDependencies` declara `@nestjs/common` y `@nestjs/core` solo hasta la 11. El proyecto usa Nest 12, así que lo esperable es un `ERESOLVE` al instalarlo, como el de la lección 7.3. No lo probé.

Antes de producción hay que elegir: resolver ese conflicto sin `--force` ni `--legacy-peer-deps` (y probar el paquete con Nest 12), o escribir una clase propia que implemente `ThrottlerStorage` sobre el Redis que ya usa BullMQ.

El otro requisito detrás de un balanceador ya está: `configurarApp` hace `set('trust proxy', TRUST_PROXY)`, y `.env.example` trae `1`. Así `req.ip` sale de `X-Forwarded-For`, y el `getTracker` del `ThrottlerGuard` usa `req.ip`. El valor es la cantidad de proxies delante de la app: si hay un CDN y además un balanceador, son 2. Los errores de cada lado están en la 8.9.

### Gasto que no queda registrado
`UsoService.registrar()` y la traza reciben el uso que entrega el AI SDK cuando la llamada termina bien. En tres casos ese uso no llega. Entonces el gasto real queda por encima de lo que muestran `uso_diario` y `trazas_llm`. La lección 6.8 («Lo que no se cuenta») ya lo adelantó para el presupuesto; acá va lo que significa en producción.

1. **Un stream que el cliente corta.** En `POST /asistente/stream`, `res.on('close')` aborta la llamada. `onEnd`, el único callback de `transmitir()` que llama a `uso.registrar()`, no corre. `onAbort` solo deja la traza `cortada`, sin tokens. Ese callback recibe `steps`, los pasos ya terminados, pero `transmitir()` tiene un solo paso: si se corta a la mitad, no hay paso terminado que sumar. `onError` tampoco registra uso. La entrada ya se envió y parte de la salida ya se generó; cuánto cobra cada proveedor por un stream cortado no lo verifiqué.
2. **Pasos de un loop antes de un error.** `conversar()` llama a `uso.registrar(resultado.totalUsage)` solo si `generateText` termina. Si el cuarto paso falla (el timeout de `timeoutMs` o un error del proveedor después de los reintentos), `generateText` lanza. Según los tipos del AI SDK 7, ese paso termina en `onStepError` y no en `onStepEnd`. Los pasos 1 a 3 sí pasaron por `onStepEnd`, y cada uno trae su `usage`, pero el callback del proyecto solo lee `content`. El `catch` llama a `traza.fallar(error, { herramientas })` sin uso: la traza queda `error` con 0 tokens.
3. **Los embeddings.** `EmbeddingsService` llama a `embed` y `embedMany` y descarta el `usage` (`{ tokens }`) que devuelven. No llama a `verificar()` ni a `registrar()`, y `NuevaTraza['operacion']` no tiene un valor para embeddings. Por ahí pasan `GET /documentos/buscar` (pública), las herramientas `buscar_politicas` y `recomendar_productos` (en el chat y por MCP), la indexación, el worker de vectorización y los evals. Por eso `/documentos/buscar` sigue respondiendo con el presupuesto agotado: solo la frena el límite por IP.

El impacto: `PRESUPUESTO_TOKENS_DIARIO` se compara con `uso_diario`. Si ese total se queda corto, el tope deja pasar más gasto del que configuraste. Y `GET /observabilidad/resumen` muestra un costo menor que el real.

Cómo se cerraría (no está en el código del curso):

- En `conversar()`, registrar en `onStepEnd` con el `usage` de cada paso, y quitar el registro final de `totalUsage` para no contar dos veces. Lo mismo en la traza: sumar los pasos y pasarlos a `traza.fallar`.
- En `transmitir()`, sumar el `usage` de los `steps` que entrega `onAbort` (sirve si hay pasos terminados). Para el paso cortado no hay `usage`: queda estimarlo o conciliar.
- En `EmbeddingsService`, registrar `usage.tokens`. El modelo de embeddings tiene otro precio, así que conviene un contador aparte y no sumarlo a los tokens del chat.
- Conciliar con la facturación del proveedor: comparar cada cierto tiempo `uso_diario` y la suma de `trazas_llm` con lo que reporta su panel. La diferencia es lo que no se registra. Y configurar el límite de gasto del panel, que no depende de tu código.

### El último tramo: un correo real
Hoy el worker «envía» insertando en `notificaciones`. Con un proveedor real, el problema de la 9.7 aparece otra vez, ahora entre tu base y la API del proveedor: no hay transacción que una el envío con el `INSERT`.

- Si envías y después guardas, y el proceso muere entre medio, el reintento envía de nuevo: correo duplicado.
- Si guardas y después envías, y el envío falla, el correo queda marcado como enviado sin haber salido.

Las dos salidas que menciona el comentario de `procesador-notificaciones.ts`:

1. **Un estado por correo.** `notificaciones` gana una columna `estado` (`pendiente` o `enviada`). El worker inserta `pendiente`, llama al proveedor y marca `enviada`. Un reintento que encuentra `enviada` no hace nada; uno que encuentra `pendiente` reintenta el envío. Queda una ventana mínima de duplicado si el proceso muere justo después de enviar.
2. **La llave de idempotencia del proveedor.** Muchos proveedores aceptan una llave por envío y descartan el segundo con la misma llave. `referencia` (`<solicitudId>-<evento>`) ya es esa llave. Revisa la documentación de tu proveedor: el nombre y la duración de la llave cambian.

### Apagado ordenado
`main.ts` llama a `configurarApp(app)`, que activa `app.enableShutdownHooks()`. Cuando la plataforma manda `SIGTERM` en un deploy:

1. `onModuleDestroy`: `PostventaService` detiene el relevo y `@nestjs/bullmq` cierra los workers, esperando los jobs en curso.
2. `onApplicationShutdown`: se cierran las colas y las conexiones.

Si un deploy corta un job a la mitad, el outbox y la idempotencia cubren el resto: el job se reintenta o el relevo lo vuelve a encolar.

### El patrón, para cualquier dominio
El mismo diseño sirve para reservas, soporte técnico, cobranza o reclamos:

1. **Herramientas pequeñas y por trabajo.** Cada una hace una cosa, con un schema estricto. El agente solo tiene las que necesita.
2. **Verificación antes de entregar datos.** Lo que el modelo ve, el usuario puede verlo.
3. **Reglas en funciones puras.** Con la fecha (y cualquier otra dependencia) como parámetro, para probar los bordes.
4. **Una persona donde hay riesgo.** El agente propone; una persona aprueba, autenticada y registrada.
5. **Concurrencia en la base.** Índices únicos y `UPDATE` condicionados en vez de `if` en el código.
6. **Efectos secundarios con outbox.** Lo que sale a otro sistema se anota en la misma transacción y se entrega al menos una vez a un consumidor idempotente.
7. **Medir siempre.** Trazas por origen, presupuesto y evals que se repiten sobre datos conocidos.

### Para leer más
- https://docs.nestjs.com/fundamentals/lifecycle-events
- https://docs.bullmq.io/guide/going-to-production
- https://docs.nestjs.com/security/rate-limiting
- https://www.anthropic.com/engineering/building-effective-agents
