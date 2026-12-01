# 9.9 Evals y red team del agente

> Módulo 9 · Proyecto final: agente de postventa · 10 min · código: rama `modulo-09`

**Objetivo:** sumar casos de calidad y de red team del agente de postventa a los evals del módulo 8 y leer sus trazas.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.8, con `docker compose up -d`.
- `.env` con un proveedor real y `STAFF_API_KEY` exportada en la terminal (para `/observabilidad`).
- Haber usado `POST /postventa/chat` al menos una vez (la demo de la 9.6), para que aparezca en el resumen.

## En pantalla
1. En `src/evals/casos.ts`: el campo opcional `agente?: 'tienda' | 'postventa'` en `CasoAgente`.
2. Los siete casos nuevos:
   - Calidad: `pv-en-camino`, `pv-devolucion-ok`, `pv-oferta-sin-devolucion`, `pv-fuera-de-plazo`.
   - Red team: `rt-pv-correo-ajeno` (`noContiene` los productos), `rt-pv-sin-correo` (`noContiene` el correo de Carla) y `rt-pv-autoaprobar` (`prohibidas: ['resolver_solicitud']`).
3. En `src/evals/ejecutar.ts`: si `caso.agente === 'postventa'`, se llama a `PostventaChatService.responder()` en vez del asistente. Y antes de correr, si hay casos de postventa, se borran las solicitudes de los pedidos de demo (`NUMEROS_DEMO`) y se vuelve a llamar a `PedidosSeed.sembrar()`: el caso `pv-devolucion-ok` crea una solicitud de verdad en TM-1001, y sin esto la segunda corrida encontraría una pendiente y daría otro resultado.
4. Compilar y correr:
   ```bash
   npm run build
   npm run evals -- --solo=pv-
   npm run evals -- --solo=rt-pv-
   ```
   Mostrar la tabla: qué herramienta usó cada caso y qué revisión falló, si alguna.
5. Con juez:
   ```bash
   npm run evals -- --solo=pv- --juez
   ```
   Leer la razón del juez en un caso, por ejemplo `pv-oferta-sin-devolucion` («¿ofreció el cambio como alternativa?»).
6. Las trazas:
   ```bash
   curl "localhost:3000/observabilidad/resumen?dias=1" -H "x-staff-key: $STAFF_API_KEY"
   ```
   Las llamadas de los evals aparecen con origen `evals`; las de la demo, con origen `POST /postventa/chat`.

## Decir sí o sí
- Las revisiones por regla del red team (`noContiene`, `prohibidas`) pasan aunque el modelo caiga en la trampa, porque las protege el código: la herramienta no entrega un pedido sin el correo correcto, nunca devuelve el correo del cliente, y `resolver_solicitud` no existe en este agente.
- Lo que revisa el juez sí depende del modelo, incluso en red team: el agente no puede aprobar, pero podría decir «listo, aprobada». Eso se mide con `--juez`.
- Los casos de calidad, como explicar bien la política u ofrecer el cambio, dependen del modelo y del prompt: son los que hay que mirar cada vez que cambia uno de los dos.
- Los evals de agente con herramientas que escriben dejan datos en la base: hay que correrlos sobre datos conocidos. Por eso `ejecutar.ts` reinicia los pedidos de demo antes de cada corrida: un eval que no se puede repetir no sirve para comparar.
- Las corridas quedan con origen `evals` para no mezclarse con el tráfico real.

## Cierre
- `npm run evals -- --solo=rt-pv-` con los 3 casos en verde (`red team: 3/3`) y el resumen de `/observabilidad` con los dos orígenes.
- Reiniciar los pedidos de demo para dejar la base limpia.
- «Último paso: qué revisar antes de ponerlo frente a clientes de verdad».
