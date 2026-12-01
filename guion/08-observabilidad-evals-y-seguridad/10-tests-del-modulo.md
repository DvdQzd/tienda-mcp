# 8.10 Tests del módulo

> Módulo 8 · Observabilidad, evals y seguridad · 8 min · código: rama `modulo-08`

**Objetivo:** cerrar el módulo con los tests del mecanismo en verde y entender la diferencia entre tests y evals.

## Antes de grabar
- Código como quedó en 8.9, o directamente la rama `modulo-08`. Si vienes tipeando, copia de `modulo-08` los specs que se explican y no se tipean: `test/observabilidad.spec.ts`, `test/evals.spec.ts` y `test/seguridad.spec.ts` completo (hasta aquí solo tenía el bloque de inyección).
- `docker compose up -d`: los tests usan la base `tienda_test` y Redis. `test/setup.ts` fija las variables que importan (proveedor `mock`, clave del equipo, precios y `LIMITE_ASISTENTE_POR_MINUTO=20`): el `.env` no influye.
- Archivos abiertos: `test/setup.ts`, `test/helpers.ts`, `test/observabilidad.spec.ts`, `test/seguridad.spec.ts`, `test/evals.spec.ts` y `src/tareas/tareas.service.ts`.

## En pantalla
1. **Ajustes a lo que ya existía**:
   - `test/setup.ts`: un precio ficticio, `PRECIO_ENTRADA_USD_MILLON=1` y `PRECIO_SALIDA_USD_MILLON=5`, para poder comprobar el costo, y `LIMITE_ASISTENTE_POR_MINUTO=20`, para que el test del límite no dependa del `.env`.
   - `test/helpers.ts`: el `TRUNCATE` agrega `trazas_llm` y `ajustes_stock`, así cada test parte sin trazas ni ajustes registrados.
   - `test/herramientas.spec.ts`: el helper `pedirYAprobar()` pide el ajuste, comprueba `esperando_aprobacion` y aprueba (con `aprobaciones: [...]`). Los dos tests de `ajustar_stock` vuelven a pasar.
2. **`observabilidad.spec.ts`** (15 tests): la redacción (tapa email, RUT y tarjeta; el celular en cinco formatos con `it.each`, de `+56 9 8765 4321` a `987654321`; no toca SKUs, precios ni tallas; vista previa corta), la traza del chat con request id, herramientas, tokens y costo (`20 × 1 + 10 × 5` = 70 dólares por millón de tokens), el id generado cuando no viene, el error del proveedor registrado, `tarea:<id>` en las tareas y `/observabilidad` (resumen, filtros y 403).
3. **`seguridad.spec.ts`** (13 tests): aprobación humana (pendiente sin cambiar el stock, rechazo con motivo, una sola vez → 409, sin clave → 403, aprobación inventada → 409, body inválido → 400), la tarea que se rechaza sola, los dos de inyección de prompts, el límite (20 en `200`, el 21 en `429` sin llamar al modelo) y tres de las reglas nuevas de 8.8:
   - con dos acciones pendientes, una pregunta nueva da 409, aprobar solo una da 409, y aprobar las dos juntas aplica los dos ajustes;
   - la misma llamada a `ajustar_stock` ejecutada dos veces (mismo `toolCallId`) suma una sola vez y deja una fila en `ajustes_stock`;
   - un ajuste imposible no queda registrado (la transacción se deshace).
4. **`evals.spec.ts`** (8 tests): las revisiones de cada tipo, ids sin repetir, una corrida con los tres tipos contra los services reales, un error que no corta la corrida y el veredicto del juez.
5. **La carrera en `TareasService.estado()`**: antes se leía el job y después su estado. Si la tarea terminaba entre las dos lecturas, la respuesta decía `completed` con un job leído antes de tener resultado. Ahora se lee primero `getJobState(id)` y después el job: el estado solo avanza, así que el job leído después ya trae lo que corresponde a ese estado.
6. Correr todo:
   ```bash
   npm test
   ```
   Esperado: 13 archivos y **107 tests** en verde (71 que venían del módulo 7 y 36 nuevos).

## Decir sí o sí
- Los tests verifican el mecanismo con modelos falsos (`MockLanguageModelV4`): que la traza se guarde, que la aprobación sirva una vez, que el límite corte. Los evals miden la calidad con modelos reales. Se necesitan los dos.
- Los tests corren en cada cambio y son gratis; los evals cuestan tokens y se corren cuando cambias prompts, herramientas o modelo.
- Sobre la carrera: al agregar trazas cambiaron los tiempos y un test de tareas empezó a fallar de vez en cuando. El bug existía desde el módulo 6 (se leía el job antes que su estado) y se arregló leyendo primero el estado. Un test que falla "a veces" casi siempre es un bug de verdad.

## Cierre
- `npm test` con los 107 tests en verde. El código final es la rama `modulo-08`.
- En el módulo 9 juntamos todo en un proyecto final: un agente de postventa con trazas, límites, aprobación de una persona y sus propios evals de red team.
