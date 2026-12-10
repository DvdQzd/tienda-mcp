# Reglas para desarrollar el curso

Para los agentes de código y para David, el autor. Léelo entero antes de tocar el repo. Si una regla no cubre tu caso, pregúntale a David.

## Qué es este repo

- `DvdQzd/tienda-mcp` es el proyecto del curso en español «NestJS + IA y agentes». David lo graba y además lo usa para aprender estos temas a fondo.
- Es un solo proyecto, la API de una tienda de poleras y polerones, que crece módulo a módulo. REST, el asistente y MCP son tres puertas a los mismos services. El mapa está en [guion/README.md](guion/README.md), sección «Arquitectura de referencia».
- Stack: NestJS 12, Vercel AI SDK 7, `@rekog/mcp-nest` 2.1, TypeORM 1.1, Postgres 16 con pgvector, BullMQ 6 con Redis 7. Las versiones exactas están en `package.json`.
- El curso funciona sin API key: con `AI_PROVIDER=mock` y `EMBEDDINGS_PROVIDER=mock`, los valores de `.env.example`. Los tests fuerzan el mock en `test/setup.ts` y usan los modelos falsos de `ai/test`: nunca gastan tokens.
- El guion vive en `guion/` (solo en `main`). Hay una copia en un Claude Doc, con una pestaña por módulo (id del proyecto `1411768b-813c-4dfe-9c9f-dcab33ea2529`). Si cambia el guion, esa copia se actualiza.
- Las láminas para grabar viven en `guion/presentaciones/`, una carpeta por deck, y son la fuente de artefactos de Claude Slides. Si cambia una lección que una lámina muestra, actualiza la lámina en el repo y en el artefacto. Ver [guion/presentaciones/README.md](guion/presentaciones/README.md).

### Ramas

Cada rama es cómo queda el código al terminar ese módulo.

| Rama | Contenido |
| --- | --- |
| `inicio` | Solo la API REST: punto de partida del video gratis de MCP |
| `video-mcp` | `inicio` más el servidor MCP: cómo queda el código al terminar el video gratis (guion en `guion/00-video-gratis-mcp/`) |
| `modulo-01` a `modulo-04` | Módulos 1 a 4 |
| `modulo-05a`, `modulo-05b` | Módulo 5, partido en dos |
| `modulo-06` a `modulo-09` | Módulos 6 a 9 |
| `main` | El código de `modulo-09`, más `guion/`, `herramientas/`, la sección «Guion del curso» del `README.md` y `guion` en `.dockerignore` |

Las ramas locales pueden estar atrasadas respecto de `origin`. Antes de empezar, haz `git fetch` y compara cada rama con `origin/<rama>`.

## Seguridad del repo (no negociable)

- El repo es privado y se queda privado. No lo hagas público, no lo copies a otro lado y no publiques su contenido (guion, código, gists, artefactos) sin que David lo pida.
- Nunca commitees secretos: API keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`), `JWT_SECRET`, `STAFF_API_KEY`, `GITHUB_CLIENT_ID` y `GITHUB_CLIENT_SECRET` reales, ni el archivo `.env`.
- Las claves reales van solo en el `.env` local, que `.gitignore` ignora.
- `.env.example` lleva solo placeholders o valores vacíos. Los valores falsos de `test/setup.ts` son de prueba y pueden quedarse.
- Antes de cada commit, revisa el diff buscando claves. Si se cuela una, no hagas push y avísale a David: hay que revocarla, no basta con borrarla.

## Cambios de código entre ramas

Un arreglo se hace en la **primera** rama donde existe el problema y se propaga hacia adelante, rama por rama, hasta `modulo-09`. Después `main` recibe el mismo código. Así lo hace la historia:

1. Commit del arreglo en la primera rama afectada (por ejemplo, `7231b86 Límite por IP: el 429 responde en español` en `modulo-08`).
2. En la rama siguiente, `git merge` de la anterior. El merge commit se llama «Trae las correcciones de modulo-0N». Resuelve los conflictos respetando lo que esa rama agregó.
3. Repite hasta `modulo-09`. Luego, en `main`, `git merge modulo-09` (ver `b06795f Trae las correcciones de modulo-09`). No pierdas lo que solo tiene `main`.
4. `package-lock.json` es distinto en cada rama. Si un cambio lo toca, regéneralo con `npm install` en cada rama y commitéalo ahí (así se hizo «package-lock: el engines de Node al día», un commit por rama).

Cada rama tiene que seguir pasando sus tests después de propagar. La cantidad de tests por rama es:

| Rama | 02 | 03 | 04 | 05a | 05b | 06 | 07 | 08 | 09 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tests | 20 | 30 | 42 | 49 | 61 | 74 | 83 | 121 | 144 |

`modulo-01` e `inicio` no tienen tests. Ojo: un `it.each` cuenta una vez por caso. Si tu cambio altera un número, actualiza en el mismo cambio el `README.md` del módulo, la lección de tests del módulo, las lecciones siguientes que citan el total y la sección «Revisión del 1 de diciembre» de `guion/README.md`.

## Código y guion van juntos

- Si cambia el código de una rama, busca cada lección que lo muestre y actualízala: pasos de «En pantalla», salidas esperadas, «Cierre» y «A fondo». Después actualiza la copia en el Claude Doc.
- Los pasos de «En pantalla» ya se probaron como alumno. No los reescribas. Solo corrige un error de hecho, con el cambio mínimo, y avísale a David qué cambiaste.

## Probar antes de dar algo por bueno

- `npm test` (es `vitest run`) en verde en cada rama tocada. Desde `modulo-05a` los tests necesitan Postgres, y desde `modulo-06` también Redis: levántalos con `docker compose up -d` (o `npm run db:up`). Usan la base `tienda_test` y la db 1 de Redis.
- `npx tsc --noEmit` sin errores en cada rama tocada.
- En `main`, `herramientas/e2e.mjs` recorre la app final de punta a punta (57 comprobaciones con el mock): REST, asistente, colas, RAG, postventa, MCP, observabilidad y límite por IP. Corre contra un servidor levantado; las instrucciones están al inicio del archivo. Úsalo después de un cambio que toque varias puertas.
- Si el cambio toca lo que ve el alumno, recorre la lección como alumno: checkout de la rama, `cp .env.example .env` (mock), `npm run start:dev` y los `curl` de la lección, comparando con las salidas esperadas.
- Di explícitamente qué no pudiste probar, en vez de suponer que funciona. Lo típico: un modelo real (no hay key de David), la imagen Docker de la app, el login real con GitHub, el conector de Claude y Windows.

## Decisiones ya tomadas

No las cambies sin preguntarle a David. Las explica [guion/README.md](guion/README.md), sección «Decisiones tomadas».

- El módulo 5 se parte en 5a (RAG sobre documentos) y 5b (vectorizar la base existente).
- ORM: TypeORM. El esquema lo definen migraciones con SQL explícito en `src/database/migrations/`. Nunca `synchronize`.
- Trazas en una tabla de Postgres (`trazas_llm`), no en OpenTelemetry.
- Vercel AI SDK, para cambiar de proveedor con `AI_PROVIDER` y `AI_MODEL`. Solo `src/llm/` conoce al proveedor.
- El modelo `mock` existe para grabar sin key y para los tests. No lo quites ni lo reemplaces.
- `engines.node` es `^22.22.3 || ^24.15.0 || >=26.0.0` en `modulo-01` a `modulo-09` y en `main`. Es el piso que pide el CLI de Nest 12. (`inicio` y `video-mcp` no tienen `engines`.)
- Desde `modulo-07`, `package.json` tiene un `overrides` para que `@rekog/mcp-nest-auth` use el `@nestjs/config` del proyecto. La librería declara `@nestjs/config ^4.0.4`; esa copia anidada pedía Nest 10 u 11 y daba `ERESOLVE` en cada `npm install`. Como solo importa `ConfigModule`, la versión 12 le sirve. Ver lección 7.3, «A fondo».
- `npm install` no debe dejar warnings `ERESOLVE` ni `EBADENGINE`. Si aparecen, se investigan; no se tapan con `--force` ni `--legacy-peer-deps`.

## Alcance

- No agregues features, refactors ni arreglos que el curso no pide sin el visto bueno de David.
- Si encuentras un problema, repórtalo con síntoma, causa y propuesta. Luego espera la decisión.

## Formato del guion

Un archivo por lección: `guion/<NN-modulo>/<NN-titulo>.md`. Así es una lección:

```markdown
# 4.3 El loop

> Módulo 4 · Tool calling · 10 min · código: rama `modulo-04`

**Objetivo:** una frase con lo que se logra.

## Antes de grabar
## En pantalla
1. Pasos numerados, con comandos y salidas esperadas.
## Decir sí o sí
## Cierre
## A fondo
### Subtítulos libres
### Para leer más
```

- «A fondo» es para que David aprenda, no para leer en cámara. Explica qué es cada concepto, cómo funciona por debajo, por qué se hizo así y no de otra forma, y los errores típicos con su síntoma. Usa extractos del código real de la rama.
- «Para leer más» lleva de 1 a 4 links `https` a documentación oficial que verificaste que existe.
- Cada lección dura de 5 a 14 minutos, tiene una sola idea y termina con el código compilando.
- El `README.md` de cada módulo abre con `# Módulo N · Título` y un párrafo con lo logrado, la rama final, los tests y la duración. Tiene diagramas, la tabla de lecciones y una línea de «Prerrequisitos». Cierra con `## Conceptos del módulo`: cada concepto en una o dos líneas, con su lección.

## Estilo del guion

- Español de Chile neutro, con tuteo. Palabras simples.
- Frases de menos de 25 palabras y párrafos cortos.
- Ejemplos concretos con nombres reales del proyecto: SKUs como `POL-NEG-M`, endpoints como `/asistente/chat`, tablas como `ajustes_stock`, variables como `STAFF_API_KEY`.
- Sin emoji, sin HTML, sin LaTeX ni `$...$`, sin «en esta sección veremos».
- Términos en inglés solo cuando son el nombre real (tool calling, embeddings), explicados la primera vez.
- Markdown simple. Bloques de código siempre con lenguaje (`ts`, `sql`, `bash`).
- En listas numeradas, el contenido de un ítem de dos cifras («10.») va con 4 espacios de sangría.
- Si el código inline contiene un backtick, envuélvelo con doble backtick y un espacio, como en la lección 8.9: ``generateKey: (_contexto, ip) => `ia:${ip}` ``.

## Exactitud

- Verifica cada afirmación técnica contra el código de la rama (`git show <rama>:<ruta>`) y contra `node_modules` o la documentación oficial.
- Nunca escribas APIs de memoria. AI SDK 7 cambió nombres: por ejemplo `onEnd` y `onAbort`, `Output.object`, `toolApproval`, `stopWhen` e `isStepCount` (`stepCountIs` quedó como alias deprecado).
- Lo que no pudiste verificar no se escribe, o se marca como «no verificado».

## Varios agentes en paralelo

- Cada agente trabaja en su propio `git worktree` y su propia rama, y edita solo su carpeta.
- Los agentes en paralelo no corren tests, no arrancan la app y no tocan Postgres, Redis ni el puerto 3000: son compartidos.
- Cada uno hace commit y **no** hace push.
- Quien coordina revisa, integra, corre las pruebas y hace push.

## Commits

- Mensaje en español. Primera línea corta que diga qué cambió, por ejemplo «Guion 8.9: el 429 con su mensaje en español».
- Termina con las líneas de atribución del modelo que hizo el cambio, separadas por una línea en blanco: `Co-Authored-By:` con el nombre real del modelo, y las demás líneas que te indique tu entorno.
- Nunca commitees `dist/`, `dump.rdb`, `reportes-evals/`, `node_modules/` ni `.env`. Todos están en `.gitignore`; no lo saltes con `git add -f`.

## Lista para cerrar un cambio

- [ ] `npm test` en verde en cada rama tocada, con el conteo esperado.
- [ ] `npx tsc --noEmit` sin errores en cada rama tocada.
- [ ] Propagado hasta `modulo-09` y `main`.
- [ ] Guion y conteos de tests al día.
- [ ] Probado como alumno con el mock, si toca lo que ve el alumno.
- [ ] Claude Doc actualizado, si cambió el guion.
- [ ] Nada secreto en el diff.
- [ ] Reporte a David: qué se hizo y qué no se pudo probar.
