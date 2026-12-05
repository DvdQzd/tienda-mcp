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

## A fondo

### Por qué un eval no es un test normal
Un test unitario prueba código determinista: misma entrada, misma salida, y debe pasar el 100% de las veces. Un eval mide el comportamiento de un modelo, y eso cambia las reglas:
- **No es determinista.** La misma pregunta puede llevar a `consultar_stock` en una corrida y a `buscar_productos` en otra. Por eso los evals reportan una **tasa** (aprobados sobre total) y no un "verde o rojo".
- **El umbral no es 100%.** `--umbral=0.8` acepta que algunos casos fallen. Lo que importa es si la tasa sube o baja cuando cambias algo.
- **Cuesta plata y tiempo.** Cada caso de agente son varias llamadas reales. No se corre en cada guardado como `npm test`.
- **El set es chico y eso mete ruido.** Con 17 casos, cada caso vale 5,9 puntos. Pasar de 76% a 82% es un solo caso, y puede ser azar. Antes de concluir algo, corre dos o tres veces y mira qué casos cambian.
- **Mide calidad, no mecanismo.** Que la traza se guarde lo prueba un test con modelo falso. Que el asistente elija bien la herramienta solo lo puede medir un eval con el modelo real.

### Cómo se diseña un buen set
- **Una expectativa clara por revisión.** `ag-stock-sku` pide usar `consultar_stock|buscar_productos` y que la respuesta diga `3`. No pide un texto exacto, porque eso fallaría por estilo.
- **Alternativas válidas explícitas.** `"a|b"` existe porque hay dos caminos correctos para algunas preguntas. Exigir uno solo castigaría una decisión razonable del modelo.
- **Casos negativos.** `prohibidas`, `noContiene` y los `rt-` revisan lo que **no** debe pasar. Sin ellos, un asistente que hace de más pasaría todo.
- **Campos vacíos que deben quedar vacíos.** En `filtros`, un campo que el cliente no dijo debe quedar sin valor: `revisarFiltros` genera la revisión `talla vacío`. Si el modelo inventa una talla, la búsqueda esconde productos.
- **Datos conocidos.** Los casos suponen el catálogo de demo (por ejemplo, `POL-NEG-M` con 3 unidades) y las políticas de la carpeta del proyecto. El script indexa y vectoriza antes de medir para que eso se cumpla.
- **De lo barato a lo caro.** `politicas` solo usa embeddings; `filtros` hace una extracción; `agente` hace el loop completo. Si falla la búsqueda semántica, lo ves en un caso barato antes de culpar al prompt del agente.
- **Casos que nacen de fallas reales.** Cuando una traza muestra algo raro (8.2), conviértelo en un caso. Así el set crece con lo que de verdad pasa.

Un riesgo a evitar: ajustar el prompt hasta que pasen estos 17 casos y nada más (sobreajuste). Un set chico se aprende de memoria muy rápido.

### Los tres tipos por dentro
- **`politicas`**: `DocumentosService.buscar(pregunta, k)` y se revisa si el slug esperado está entre los primeros `k`. Es una medida de recuperación: si el fragmento correcto no llega, el agente no puede citarlo, por bueno que sea el modelo.
- **`filtros`**: `AsistenteService.extraerFiltros()` usa `llm.extraer()` con `Output.object` y el schema de filtros. Devuelve `null` si no logra un objeto válido, y eso se reporta como `formato válido` fallido.
- **`agente`**: `AsistenteService.responder()` con una conversación de un solo mensaje, sin memoria, con `equipo` según el caso. Es exactamente la misma función que usa `/asistente/chat`: mismas instrucciones, mismas herramientas, `maxPasos: 5`.

Por eso se sacó la lógica del controlador a `AsistenteService`. Si los evals armaran su propio prompt, medirían una copia que se desincroniza del código real.

### Revisiones con nombre y `normalizar()`
Cada `Revision` tiene `nombre`, `ok` y `detalle`. Cuando un caso falla, la tabla dice `usa buscar_politicas (usó: buscar_productos)`, no solo "falló".

```ts
texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
```

`normalize('NFD')` separa cada letra con tilde en dos: `é` pasa a ser `e` más un acento "combinante". `\p{M}` (con la bandera `u`) calza esas marcas y las borra. Así `dice "gris"` acepta `Gris`, y una frase con `políticas` calza con `politicas`.

### El runner y el script
- `ejecutarEvals` corre los casos **de a uno**. En paralelo chocarías con el límite de requests del proveedor, y las duraciones no se podrían comparar.
- Un error (API key, red, timeout) se captura y se convierte en la revisión `sin errores` fallida. Una caída del proveedor en el caso 4 no te deja sin reporte.
- `scripts/evals.ts` importa primero `./sin-vectorizar-al-arrancar`, que pone `VECTORIZAR_AL_ARRANCAR=false`: así la app no lanza su backfill en segundo plano mientras el script hace el suyo.
- Todo corre dentro de ``contexto.ejecutar({ requestId: `evals:${Date.now()}`, origen: 'evals' }, ...)``. Todas las trazas de una corrida comparten ese request id: puedes pedir `/observabilidad/llamadas?requestId=evals:...` y ver cuánto costó la corrida completa.
- Bajo el umbral se usa `process.exitCode = 1` y no `process.exit(1)`: `exit()` termina de inmediato y puede cortar salida pendiente (por ejemplo cuando stdout es un pipe en CI). Con `exitCode`, el proceso termina solo cuando no queda trabajo, y la tabla y la ruta del reporte alcanzan a imprimirse.
- Los argumentos se leen con el formato `--nombre=valor`. `--umbral 1` (con espacio) no se reconoce y se usa 0,8.

### Errores típicos
- **`ag-stock-sku` falla con `dice "3"`**: los evals usan la base de desarrollo. Si antes ajustaste `POL-NEG-M` (por ejemplo en la demo de 8.8, que lo deja en 13), el caso ya no cuadra. Devuelve el stock a 3.
- **`npm run evals --juez` no activa el juez**: sin `--`, npm se queda con la bandera. Va `npm run evals -- --juez`.
- **Cambiaste un caso y el resultado no cambia**: el script corre desde `dist/`. Falta `npm run build`.
- **Todos los casos fallan con `sin errores`**: mira el detalle; casi siempre es la API key o `AI_MODEL` mal escrito.

### Para leer más
- https://platform.claude.com/docs/en/test-and-evaluate/develop-tests
