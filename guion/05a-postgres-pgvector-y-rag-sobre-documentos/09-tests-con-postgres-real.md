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
5. En `buscar.spec.ts`, `describe('ProductosService (Postgres)')`: los dos tests de `filtrar` que ya existían y el de la búsqueda con plurales de la 4.4 (más `100%`, que no encuentra nada porque el `%` va literal), ahora contra la base, y dos nuevos: `buscar` ignora tildes y exige todas las palabras, y la carrera del stock de la 5a.3: tres `ajustarStock('POL-NEG-M', -2, ...)` con `Promise.allSettled`, solo una se cumple y el stock queda en 1.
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
