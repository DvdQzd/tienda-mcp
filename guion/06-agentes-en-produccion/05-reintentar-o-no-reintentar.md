# 6.5 Reintentar o no reintentar

> Módulo 6 · Agentes en producción · 6 min · código: rama `modulo-06`

**Objetivo:** entender por qué la vectorización se reintenta sola y una tarea del agente no.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.4. En esta lección no se escribe código.
- Abiertos, uno al lado del otro: `src/productos/productos-vectorizacion.service.ts` (`alCambiarTexto`) y `src/tareas/tareas.service.ts` (`crear`). También `src/llm/llm.service.ts` (`conversar`) y `src/tareas/procesador-tareas.ts` (`@Processor`).

## En pantalla
1. Comparar `attempts: 5` con backoff en la vectorización y `attempts: 1` en las tareas, con su comentario.
2. En `conversar()`, señalar `maxRetries: 2`: son los reintentos de cada llamada al modelo.
3. En `procesador-tareas.ts`, señalar `maxStalledCount: 0` y su comentario.
4. Una lámina simple: "la tarea falla en el paso 4 de 5". Pasos 1 a 3: buscar, consultar stock, `ajustar_stock`. Paso 4: el proveedor responde error. ¿Qué pasa si BullMQ la reintenta desde el principio?

## Decir sí o sí
- Vectorizar dos veces el mismo producto da el mismo resultado: es idempotente. Además, la escritura optimista descarta un vector viejo. Reintentarlo es seguro.
- Un agente que ya ajustó el stock y falla en el último paso lo ajustaría de nuevo si se reintenta. Por eso la tarea queda `failed` con el motivo, y repetirla lo decide una persona.
- Los reintentos seguros ocurren adentro, en cada llamada al modelo (`maxRetries: 2`). Se repite solo la llamada que falló (por ejemplo, un 429 o un error 5xx del proveedor) y no se vuelve a ejecutar ninguna herramienta.
- En este módulo, una tarea creada con la clave del equipo puede ajustar stock sin que nadie lo confirme. En el módulo 8 las tareas en segundo plano dejan de poder hacerlo.
- `attempts: 1` cubre los errores, pero no un proceso que se muere a mitad de camino. Un Ctrl+C, un deploy o el reinicio del modo watch esperan a la tarea en curso (es el `enableShutdownHooks()` de la 6.2). Pero un `kill -9`, una caída de la máquina o una plataforma que se cansa de esperar lo matan igual. En ese caso BullMQ ve el job como "stalled" y, con su configuración por defecto (`maxStalledCount: 1`), lo vuelve a poner en la cola una vez: el agente se repetiría desde el principio. Por eso el worker de tareas usa `maxStalledCount: 0`: una tarea cortada queda `failed` y repetirla lo decide una persona. La vectorización se queda con el valor por defecto, porque repetirla es seguro.

## Cierre
- Sin código nuevo (el `maxStalledCount` se escribió en la 6.4): `npm run build` sigue compilando.
- "Las tareas no tienen memoria: cada una empieza de cero. En la siguiente le damos memoria al chat."

## A fondo

### Tres garantías de entrega
Cuando un sistema mueve trabajo entre procesos, puede prometer una de tres cosas:
- At most once (como mucho una vez): el trabajo corre una vez o ninguna. Si algo falla, se pierde.
- At least once (al menos una vez): el trabajo no se pierde, pero puede correr dos o más veces.
- Exactly once (exactamente una vez): lo ideal, pero imposible en general cuando el trabajo toca un sistema externo. Si el proceso muere justo después de escribir en Postgres y antes de avisar a Redis que terminó, nadie puede distinguir ese caso de "murió antes de escribir".

BullMQ está diseñado para at least once. Un job en `active` cuyo worker desaparece vuelve a la cola y otro worker lo corre desde el principio. Por eso la regla práctica es: si un trabajo puede correr dos veces, tiene que ser idempotente.

En este módulo hay una cola de cada tipo:
- `vectorizacion` es at least once: `attempts: 5` y el `maxStalledCount` por defecto (1). Es seguro porque el trabajo es idempotente.
- `tareas-agente` es, en la práctica, at most once: `attempts: 1` y `maxStalledCount: 0`. Una tarea que falla o se corta queda `failed`, visible, y una persona decide.

### Idempotencia
Una operación es idempotente si hacerla dos veces deja el sistema igual que hacerla una vez.

Vectorizar `LIN-BEI-M` es idempotente: el mismo texto con el mismo modelo da el mismo vector, y el `UPDATE` sobrescribe la fila con el mismo valor. Si el texto cambió entre medio, la escritura optimista descarta el vector viejo.

`ajustar_stock` no lo es: suma una cantidad al stock. Si el agente ajusta `+5` y la tarea se repite desde el principio, el stock sube `+10`. Peor: el modelo puede tomar otro camino la segunda vez, porque no es determinista.

Formas de volver idempotente una escritura (ninguna está en el código del módulo):
- Valores absolutos en vez de diferencias: "dejar el stock en 12" en vez de "sumar 5".
- Una llave de idempotencia por operación: guardar en una tabla con restricción `UNIQUE` el id de cada operación aplicada y saltarse las repetidas.
- En la API, un header `Idempotency-Key` que se use como `jobId`. Si el cliente reintenta el `POST` porque se le cortó la red, BullMQ no agrega un job con un id que ya existe.

### Qué pasa si el worker muere a la mitad
BullMQ no sabe que un proceso murió. Lo deduce con un lock que expira:

1. Al tomar un job, el worker crea `bull:tareas-agente:<id>:lock` con `PX 30000` (30 s, el `lockDuration` por defecto).
2. Mientras trabaja, lo renueva cada 15 s (la mitad de `lockDuration`). Al renovarlo, también saca el id del set `bull:tareas-agente:stalled`.
3. Cada worker vivo corre un chequeo cada 30 s (`stalledInterval`). El chequeo hace dos cosas. Primero, revisa los ids que quedaron en `:stalled` desde la pasada anterior: si su lock ya no existe, el job está "stalled". Después, mete en `:stalled` todos los ids de `:active`, para revisarlos en la próxima pasada.
4. A un job stalled le suma 1 al campo `stc` del hash. Si `stc` no supera `maxStalledCount`, lo devuelve a `wait` y se corre de nuevo desde el principio.
5. Si lo supera, le marca una falla diferida (campo `defa` con el texto `job stalled more than allowable limit`) y lo devuelve a `wait`. El próximo worker que lo toma no llama a `process`: lo pasa directo a `failed` con ese motivo.

Con `maxStalledCount: 0`, la primera vez que una tarea queda stalled ya supera el límite. Con el valor por defecto, 1, se repite una vez y la segunda vez falla.

Un ejemplo con horas. A las 10:00:00 el proceso muere de golpe (un `kill -9`) con una tarea en el paso 3. Nadie renueva el lock, que expira a las 10:00:30. A las 10:00:10 vuelves a arrancar la app. Su worker hace un chequeo al partir (o se lo salta, si otro chequeo corrió hace menos de 30 s), pero el lock todavía existe: a lo más marca el id. En la pasada siguiente, unos 30 s después, el lock ya no está y la tarea se declara stalled. Con `maxStalledCount: 0`, queda `failed`. Mientras no haya ningún worker vivo, la tarea sigue en `active` para siempre: el chequeo lo hacen los workers.

Los tiempos del ejemplo salen de los valores por defecto y del código del script `moveStalledJobsToWait-9.lua`. No los medí con un reloj.

### Cierre ordenado
`main.ts` llama a `app.enableShutdownHooks()` desde la 6.2. Al recibir `SIGINT` (Ctrl+C) o `SIGTERM`, Nest corre `onModuleDestroy` y `BullExplorer` hace `worker.close()`: el worker no toma jobs nuevos y espera a que terminen los que tiene en curso. Así un Ctrl+C con una tarea a medias la deja `completed`, no stalled. Sin esa llamada, el proceso moría al tiro y la tarea quedaba en `active` hasta el chequeo de stalled.

Aun así no alcanza para todo. Las plataformas de deploy mandan `SIGTERM` y, tras un plazo, matan el proceso. Una tarea de hasta 2 minutos puede pasarse de ese plazo. Por eso `maxStalledCount: 0` sigue haciendo falta.

Hay un caso raro más. Si el proceso sigue vivo pero no logra renovar el lock (el event loop se bloquea más de 30 s, o pierde la conexión con Redis), BullMQ declara stalled una tarea que en realidad sigue corriendo. Con `maxStalledCount: 0` queda `failed`. Cuando el worker original termina, falla al guardar el resultado con un error `Missing lock for job …`. No se duplica el trabajo, pero el estado dice `failed` aunque el agente haya terminado.

### Las tres capas de reintento
- Dentro de cada llamada al modelo: `maxRetries: 2` del AI SDK. Reintenta solo errores de la API marcados como reintentables (408, 409, 429 y 5xx). Espera 2 s y luego 4 s, o lo que diga el header `retry-after` del proveedor si es razonable. Se repite solo esa llamada, no las herramientas ya ejecutadas.
- Por job: `attempts` y `backoff` de BullMQ. Repiten `process` completo cuando lanza un error.
- Por proceso: la recuperación de stalled. Repite `process` completo cuando el worker desaparece.

Cuanto más afuera está la capa, más trabajo repite. Por eso el agente solo usa la capa de adentro.

### Para leer más
- https://docs.bullmq.io/guide/workers/stalled-jobs
- https://docs.bullmq.io/patterns/idempotent-jobs
- https://docs.bullmq.io/guide/going-to-production
