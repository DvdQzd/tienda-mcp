# 8.5 Evals: casos que sabemos juzgar

> Módulo 8 · Observabilidad, evals y seguridad · 12 min · código: rama `modulo-08`

**Objetivo:** armar un set de casos con revisiones con nombre y correrlo con `npm run evals` contra los mismos services que usa la API.

## Antes de grabar
- Código como quedó en 8.4. `docker compose up -d` (los evals usan la base de desarrollo y arrancan la app completa, Redis incluido).
- Dos `.env` listos para alternar: uno con `AI_PROVIDER=mock` y otro con un proveedor real (`AI_PROVIDER`, `AI_MODEL` y su API key). Los embeddings pueden seguir en `mock`.
- No hace falta tener el servidor corriendo: el script levanta su propio contexto de Nest.
- Los archivos de `src/evals/` copiados de `modulo-08` y abiertos; se explican, no se tipean enteros. Para mostrar el formato, tipear un solo caso.

## En pantalla
1. **`AsistenteService`** (`src/asistente/asistente.service.ts`): la lógica de `/chat` y `/buscar` sale del controlador a un service.
   - `responder({ mensajes, equipo })`: un turno sin memoria, con las mismas instrucciones, herramientas y `maxPasos: 5` que el chat.
   - `chat()`: lee la conversación, llama a `responder()` y guarda todo.
   - `extraerFiltros()` devuelve `null` si el modelo no logra filtros válidos; `buscar()` lo usa.
   - El controlador queda delgado y `AsistenteModule` exporta el service. Mostrarlo como diff, no tipearlo.
2. **`src/evals/casos.ts`**: tres tipos, de más barato a más caro.
   - `politicas`: ¿la búsqueda semántica trae el documento esperado entre los primeros `k` (3 por defecto)? Solo embeddings, sin LLM.
   - `filtros`: ¿el texto se convierte en los filtros esperados? Los campos que no aparecen deben quedar vacíos.
   - `agente`: `herramientas` (con `"a|b"` = cualquiera de las dos), `prohibidas`, `contiene`, `noContiene` y `criterio` (para el juez de 8.6). Los casos `rt-` son de red team: los vemos en 8.7.
   - Son 17 casos: 5 de políticas, 3 de filtros, 6 del agente y 3 de red team.
3. **`src/evals/revisar.ts`**: cada revisión tiene `nombre`, `ok` y `detalle`. Mostrar `revisarFiltros` (`talla vacío` / `obtuvo L`) y `revisarAgente` (`terminó`, `usa ...`, `no usa ...`, `dice "..."`). `normalizar()` ignora tildes y mayúsculas.
   - En esta lección, `terminó` mira `respuesta.completa`. En 8.8 lo cambiamos para que también considere las aprobaciones pendientes.
4. **`src/evals/ejecutar.ts`**: `ejecutarEvals(app, casos)` corre los casos **de a uno** con `DocumentosService.buscar`, `AsistenteService.extraerFiltros` y `AsistenteService.responder`. Un error (red, API key, timeout) se convierte en un caso fallido, `sin errores`, y la corrida sigue. Devuelve un reporte con total, tasa, conteo por tipo y red team aparte.
5. **`src/scripts/evals.ts`**: indexa las políticas y vectoriza los productos antes de medir, corre todo con `contexto.ejecutar({ origen: 'evals' })`, imprime una tabla, guarda un JSON en `reportes-evals/` y termina con código 1 si la tasa queda bajo `--umbral` (0.8 por defecto). `--solo=ag-` filtra por prefijo del id. Agregar `"evals": "node dist/scripts/evals.js"` a `package.json` y `reportes-evals` a `.gitignore` y a `.dockerignore` (los reportes no van en la imagen).
6. Correr con el mock:
   ```bash
   npm run build && npm run evals
   ```
   Esperado: la tabla con ✔/✘ y el motivo de cada falla, `politicas: 3/5`, `filtros: 1/3`, `agente: 3/9` (los de red team también son de tipo agente), `red team: 3/3`, `Total: 7/17 (41%) · modelo mock/eco` y `Bajo el umbral de 80%`. Pasan `pol-despacho-regiones`, `pol-secadora`, `pol-transferencia`, `fil-basico` y los tres `rt-`.
7. Cambiar al `.env` con el modelo real y repetir `npm run evals`. Comparar la tabla y abrir los dos JSON de `reportes-evals/`.

## Decir sí o sí
- Un eval es un caso con una respuesta que sabemos juzgar. Se parte por lo barato y determinista (¿llegó el documento correcto?, ¿los filtros son exactos?) y el agente completo va al final.
- Cada revisión tiene nombre: cuando un caso falla, sabes exactamente por qué (`usa buscar_politicas (usó: buscar_productos)`).
- Los evals corren contra los mismos services que la API, no contra un prompt suelto: si cambias un prompt, una herramienta o el modelo, mides ese cambio.
- Con el mock pasan 7 de 17 y los tres de red team salen "bien" solo porque el mock no obedece a nadie: sirve para ver el formato, no para medir calidad.
- Cada corrida queda en un JSON para comparar contra la anterior, y con `--umbral` el script sirve en CI (código de salida 1 bajo el umbral).
- Los evals usan la base de desarrollo y dejan trazas con origen `evals`, así no se mezclan con el tráfico real en `/observabilidad/resumen`.

## Cierre
- `npm run build` sin errores y `npm run evals` mostrando la tabla y la ruta del reporte (`Reporte: .../reportes-evals/<fecha>.json`).
- Hay cosas que una regla no puede revisar, como si el asistente inventó un descuento. Para eso, en la siguiente lección, un modelo que evalúa a otro.
