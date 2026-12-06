# 5a.9 Tests con Postgres real

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 10 min · código: rama `modulo-05a`

**Objetivo:** que todos los tests corran contra una base Postgres de verdad, que parte siempre desde el mismo estado, y con modelos de IA falsos.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 5a.8. `npm test` está en rojo desde la 5a.2.
- `docker compose up -d`. Comprueba que existe la base de tests: `docker compose exec db psql -U postgres -l` lista `tienda_test` (si no, `docker compose exec db createdb -U postgres tienda_test`).
- El `.env` no importa: `test/setup.ts` fuerza mocks, la clave del equipo y la base de tests.
- Ten listo el diff de `test/` entre `modulo-04` y `modulo-05a` para mostrar el refactor sin tipearlo: `git diff modulo-04..modulo-05a -- test/`.
- Archivos abiertos: `vitest.config.mts`, `test/setup.ts`, `test/helpers.ts`.

## En pantalla
1. Crea `test/setup.ts`:
   ```ts
   // Corre antes de cada archivo de test, antes de importar la app
   // (ConfigModule lee el entorno al importarse).
   process.env.DATABASE_URL =
     process.env.DATABASE_URL_TEST ?? 'postgres://postgres:postgres@localhost:5432/tienda_test';
   process.env.STAFF_API_KEY = 'clave-del-equipo-para-tests';
   process.env.AI_PROVIDER = 'mock';
   process.env.EMBEDDINGS_PROVIDER = 'mock';
   ```
2. En `vitest.config.mts` agrega `setupFiles: ['test/setup.ts']` y `fileParallelism: false`.
3. Crea `test/helpers.ts`:
   - `crearApp({ modelo?, embeddings? })`: levanta `AppModule` reemplazando `LLM_MODEL` y `EMBEDDING_MODEL`, hace `TRUNCATE productos, documentos, fragmentos RESTART IDENTITY CASCADE`, llama a `ProductosSeed.sembrar()` y a `DocumentosService.indexarCarpeta()`, y devuelve `{ app, http }`.
   - `texto()` y `llamar()`, las respuestas falsas del modelo que antes estaban copiadas en cada spec.
   - `CLAVE_EQUIPO`, la misma clave de `setup.ts`.
4. Muestra el diff de los specs que ya existían: `asistente.spec.ts`, `buscar.spec.ts` y `herramientas.spec.ts` dejan su propio `crearApp` y usan el de `helpers.ts`. Tres detalles:
   - El enum de colores ahora sale en orden alfabético: `["azul","blanco","gris","negro"]`.
   - `filtrar` espera `['PLN-AZU-M', 'PLN-GRI-L', 'PLN-GRI-XL']`: los dos grises cuestan lo mismo, y el orden entre ellos lo fija el desempate por `sku` de la 5a.2.
   - En `herramientas.spec.ts`, los dos tests de `ProductosHerramientas` quedan en uno, y el test de `/asistente/chat` ahora comprueba que el cliente sí recibe `buscar_politicas`.
5. En `buscar.spec.ts`, `describe('ProductosService (Postgres)')`: los dos tests de `filtrar` que ya existían y el de la búsqueda con plurales de la 4.4 (más `100%`, que no encuentra nada porque el `%` va literal), ahora contra la base, el que revisa que "polera" no trae polerones, y dos nuevos: `buscar` ignora tildes y exige todas las palabras, y la carrera del stock de la 5a.3: tres `ajustarStock('POL-NEG-M', -2, ...)` con `Promise.allSettled`, solo una se cumple y el stock queda en 1.
6. Completa `test/documentos.spec.ts` con `describe('Búsqueda semántica en las políticas')`, 4 tests: encuentra primero "Productos en oferta", `zapatillas` no devuelve nada, solo el equipo re-indexa (403 y luego 201 con 5 documentos), y el asistente recibe los fragmentos con `"fuente":"Cambios y devoluciones"`.
7. `asistente.spec.ts` ya usa `crearApp` de `helpers.ts`, y su test de validación suma `/documentos/buscar?q=a` (400) y `q=uno&q=dos` (400).
8. Corre `npm test`: 7 archivos y 41 tests en verde.

## Decir sí o sí
- Mockear el repositorio habría escondido los bugs que importan: el SQL, el `CHECK` y la carrera del stock. La base es real; lo único falso son los modelos de IA.
- `setup.ts` corre antes de importar la app, porque `ConfigModule` lee el entorno al importarse.
- Cada test parte del mismo estado: tablas vacías, catálogo de demo y políticas indexadas.
- `fileParallelism: false`: todos los archivos comparten `tienda_test`, así que corren de a uno.
- Nunca apuntes los tests a la base de desarrollo: el `TRUNCATE` la deja vacía. Para usar otra base, define `DATABASE_URL_TEST`.
- Los embeddings falsos son deterministas: el mismo texto da siempre el mismo vector, así que los tests de búsqueda no fallan al azar.

## Cierre
- `npm test` con 41 tests pasando (eran 34 al final del módulo 4).
- "Las políticas ya se buscan por significado. Pero el catálogo todavía se busca por palabras exactas. En el módulo 5b vectorizamos una base que ya existe y está en uso: la de productos."

## A fondo

### Por qué una base real y no un repositorio falso
Con un `Repository` falso, el test comprobaría que el service llama a `createQueryBuilder` con ciertos argumentos. No comprobaría lo que importa: que el SQL es válido, que `unaccent` existe, que el `CHECK` rechaza un stock negativo, que dos `UPDATE` simultáneos se ordenan bien y que `<=>` devuelve el fragmento correcto. Esos bugs solo aparecen contra Postgres.

El costo es real: los tests necesitan Docker arriba y son más lentos, porque cada test levanta la app completa, vacía tablas y vuelve a sembrar. A cambio, lo único falso son los dos modelos de IA, que son justo lo que no quieres pagar ni depender de su azar en cada test.

Una alternativa común es Testcontainers: cada corrida levanta su propio contenedor de Postgres y lo bota al final. Aísla mejor (no compartes `tienda_test` con nadie), pero cada corrida espera a que arranque un contenedor. Aquí basta con el compose que ya tienes.

### El orden en que pasan las cosas
1. Vitest arranca un worker. Por `fileParallelism: false`, usa uno solo (la opción fuerza `maxWorkers` a 1) y corre los archivos de a uno.
2. Antes de cada archivo de test corre `test/setup.ts`. Fija `DATABASE_URL`, `STAFF_API_KEY`, `AI_PROVIDER` y `EMBEDDINGS_PROVIDER` en `process.env`.
3. El archivo importa `helpers.ts`, que importa `AppModule`. Al evaluarse el decorador `@Module`, se llama a `ConfigModule.forRoot`, que lee el `.env`. Las variables que ya están en `process.env` ganan sobre las del archivo: por eso tu `.env` no importa.
4. `crearApp` compila el módulo con `overrideProvider(LLM_MODEL)` y `overrideProvider(EMBEDDING_MODEL)`. `useValue` reemplaza la factory: `crearModelo` y `crearModeloEmbeddings` nunca corren.
5. `app.init()` conecta, corre migraciones pendientes y dispara `onApplicationBootstrap`. Los seeds corren aquí, pero solo si las tablas están vacías. Da lo mismo: lo que viene los pisa.
6. `TRUNCATE productos, documentos, fragmentos RESTART IDENTITY CASCADE` vacía las tres tablas de una vez. `RESTART IDENTITY` reinicia las secuencias de los `serial`, así que los `id` vuelven a partir en 1. `CASCADE` permite vaciar `documentos` aunque `fragmentos` apunte a ella. Es mucho más rápido que un `DELETE`, a cambio de un bloqueo exclusivo de las tablas mientras dura, lo que aquí no molesta porque nadie más las usa.
7. `sembrar()` carga los 7 productos e `indexarCarpeta()` vectoriza las 5 políticas con el mock: 5 llamadas a `doEmbed`, sin red.
8. Corre el test. En `afterEach`, `app.close()` dispara el apagado de Nest y `@nestjs/typeorm` cierra el pool de conexiones.

### Por qué `app.close()` importa
Cada app abre su propio pool de conexiones (el de `pg` permite hasta 10 por defecto). Si un test no cierra la app, sus conexiones quedan abiertas hasta que termina el proceso. Con suficientes tests, Postgres llega a su límite (`max_connections`, 100 por defecto) y responde `sorry, too many clients already`. Otro síntoma: vitest termina los tests pero el proceso no sale.

El patrón `let app` más `afterEach(() => app?.close())` cubre también el caso en que el test falla a la mitad.

### Determinismo
Un test que falla a veces es peor que uno que no existe. En este módulo hay tres fuentes de azar, y las tres están controladas:
- **El orden de las filas.** SQL no garantiza orden sin `ORDER BY`. `filtrar` desempata por `sku`, `buscar` ordena por `sku` y `opciones()` ordena alfabéticamente.
- **Los embeddings.** El mock es una función pura: el mismo texto da siempre el mismo vector. Por eso el test puede exigir que "Productos en oferta" salga primero.
- **El modelo de chat.** `MockLanguageModelV4` con `doGenerate` como arreglo devuelve la primera respuesta en la primera llamada y la segunda en la segunda. `llamar('buscar_politicas', {...})` arma una llamada a herramienta y `texto(...)` una respuesta final. `doGenerateCalls` guarda lo que el SDK le mandó en cada llamada, y eso permite revisar el prompt.

La carrera del stock sí es concurrente de verdad, pero su resultado es determinista: Postgres serializa los tres `UPDATE`, así que siempre pasa exactamente uno. Se usa `Promise.allSettled` y no `Promise.all` porque `Promise.all` se rechaza con el primer error sin esperar a los demás, y el test necesita contar cuántas se cumplieron.

### Qué cubre cada archivo nuevo o cambiado
- `buscar.spec.ts`: `ProductosService` contra Postgres (filtros, búsqueda, tildes y la carrera) y `POST /asistente/buscar` con un modelo falso.
- `documentos.spec.ts`: `fragmentar` como función pura, más la búsqueda, el umbral, la re-indexación protegida y el resultado de la herramienta en el chat.
- `asistente.spec.ts` y `herramientas.spec.ts`: lo mismo que en el módulo 4, ahora con `crearApp` de `helpers.ts`.

### Errores típicos
- `connect ECONNREFUSED 127.0.0.1:5432`: Docker no está arriba. `docker compose up -d`.
- `database "tienda_test" does not exist`: el volumen se creó sin `init-db.sql`. `docker compose exec db createdb -U postgres tienda_test`.
- Tests que pasan solos y fallan juntos: estado compartido. Revisa que todos usen `crearApp`, y que `fileParallelism` siga en `false`.
- Tu base de desarrollo quedó vacía: `DATABASE_URL_TEST` apunta a `tienda`. El `TRUNCATE` no pregunta.
- Un test de búsqueda falla después de editar una política: los tests indexan `docs/politicas/` reales, así que cambiar el texto cambia las distancias. Es intencional: el test te avisa que la búsqueda cambió.

### Para leer más
- https://vitest.dev/config/setupfiles
- https://vitest.dev/config/fileparallelism
- https://docs.nestjs.com/fundamentals/testing
- https://www.postgresql.org/docs/16/sql-truncate.html
