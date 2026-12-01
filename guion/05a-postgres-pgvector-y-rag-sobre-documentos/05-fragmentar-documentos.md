# 5a.5 Fragmentar documentos

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 8 min · código: rama `modulo-05a`

**Objetivo:** cortar cada política en fragmentos por sección, y que cada fragmento diga de qué documento y sección viene.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 5a.4.
- Copia la carpeta `docs/politicas/` desde la rama `modulo-05a` (cinco archivos `.md`).
- No hace falta Docker ni `.env` para esta lección: `fragmentar` es una función pura.
- Archivos abiertos: `docs/politicas/cambios-y-devoluciones.md` y `docs/politicas/guia-de-tallas.md`.

## En pantalla
1. Recorre `docs/politicas/`: cambios y devoluciones, cuidado de prendas, despacho, guía de tallas y medios de pago. Son ficticias. En `cambios-y-devoluciones.md` muestra la forma: `#` título, una nota `>` y secciones `##`.
2. Crea `src/documentos/fragmentar.ts`:
   - El título sale de la línea `# `.
   - Se saltan las líneas `# ` y `> ` (título y notas).
   - Cada `## ` abre una sección nueva.
   - Cada fragmento parte con `Título — Sección` y una línea en blanco.
   - Si una sección pasa de 1200 caracteres (`MAX_CARACTERES`), `agruparParrafos` la corta por párrafos y repite el encabezado en cada parte.
3. Crea `test/documentos.spec.ts` solo con el `describe('fragmentar')` de la rama (2 tests: divide por secciones con el encabezado, y corta las secciones largas). Esos tests no usan base de datos.
4. Corre `npx vitest run test/documentos.spec.ts`: 2 tests en verde.
5. Míralo con un documento real:
   ```bash
   npm run build
   node -e "const {fragmentar}=require('./dist/documentos/fragmentar.js'); console.log(fragmentar(require('fs').readFileSync('docs/politicas/cambios-y-devoluciones.md','utf8')).fragmentos.join('\n---\n'))"
   ```
   Salen 5 fragmentos separados por `---`. Detente en el segundo:
   ```
   Cambios y devoluciones — Productos en oferta

   Los productos comprados en oferta se pueden cambiar por talla o color, pero no tienen devolución de dinero, salvo que tengan una falla de fabricación.
   ```
6. Abre `guia-de-tallas.md`, sección "Medidas de los polerones": es solo una tabla con números. Sin el encabezado "Guía de tallas — Medidas de los polerones", ese fragmento no diría de qué habla.

## Decir sí o sí
- Un párrafo suelto como "Tienes 30 días corridos..." no dice de qué habla. El encabezado le da contexto al embedding y al modelo, y además le da la fuente para citar.
- Fragmentar mal es la causa más común de un RAG que responde mal: pedazos muy grandes mezclan temas y diluyen el significado; pedazos muy chicos pierden el contexto.
- Cortamos por la estructura que ya tiene el documento (sus secciones), no cada N caracteres a ciegas.
- El texto que va antes del primer `##` y las líneas `>` no se indexan: las políticas se escriben con secciones.

## Cierre
- `npx vitest run test/documentos.spec.ts` con 2 tests en verde y `npm run build` sin errores.
- "Ya tenemos los fragmentos y sabemos convertirlos en vectores. En la próxima lección los guardamos en Postgres."
