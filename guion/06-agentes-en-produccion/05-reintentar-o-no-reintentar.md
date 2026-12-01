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
- `attempts: 1` cubre los errores, pero no un proceso que se muere a mitad de camino (un Ctrl+C, un deploy o el reinicio del modo watch). En ese caso BullMQ ve el job como "stalled" y, con su configuración por defecto (`maxStalledCount: 1`), lo vuelve a poner en la cola una vez: el agente se repetiría desde el principio. Por eso el worker de tareas usa `maxStalledCount: 0`: una tarea cortada queda `failed` y repetirla lo decide una persona. La vectorización se queda con el valor por defecto, porque repetirla es seguro.

## Cierre
- Sin código nuevo (el `maxStalledCount` se escribió en la 6.4): `npm run build` sigue compilando.
- "Las tareas no tienen memoria: cada una empieza de cero. En la siguiente le damos memoria al chat."
