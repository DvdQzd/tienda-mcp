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

## A fondo

### Por qué no vectorizar el documento entero
Un embedding resume un texto completo en un solo punto. Si el texto habla de cinco cosas, el punto queda en un promedio de las cinco y no se parece mucho a ninguna. "Cambios y devoluciones" completo mezcla plazos, ofertas, devoluciones de dinero, fallas y el trámite. Una pregunta sobre ofertas quedaría a media distancia de todo.

Hay tres razones más:
- **Lo que recibe el modelo de chat.** La búsqueda devuelve fragmentos, no documentos. Cuatro fragmentos cortos cuestan pocos tokens y le dan al modelo justo lo necesario. Cinco documentos enteros cuestan más y lo distraen.
- **Límites del modelo de embeddings.** Cada modelo acepta un máximo de tokens por texto. Un manual largo no cabe en una sola llamada.
- **Citar.** Un fragmento con su sección permite decir de dónde salió la respuesta, con precisión.

### Qué hace `fragmentar`, paso a paso
Con `cambios-y-devoluciones.md`:

1. Busca la primera línea que empieza con `# ` y saca el título: `Cambios y devoluciones`. Si no hay, usa `Sin título`.
2. Recorre las líneas. Salta las que empiezan con `# ` o `> `. Cada `## ` abre una sección nueva con su nombre. Las demás líneas se agregan a la sección abierta. Las que están antes del primer `## ` se descartan.
3. Por cada sección arma el encabezado `Cambios y devoluciones — Productos en oferta`, junta sus líneas y quita espacios sobrantes. Si queda vacía, la omite.
4. Si el cuerpo mide hasta 1200 caracteres, el fragmento es `encabezado + línea en blanco + cuerpo`. Si mide más, `agruparParrafos` lo divide.

Las cinco políticas dan 5, 4, 4, 3 y 4 fragmentos: 20 en total. El más largo mide 414 caracteres ("Despacho — Plazos de entrega") y el más corto, 120. Ninguno llega a 1200, así que con estos documentos `agruparParrafos` nunca se activa. El segundo test de `fragmentar` existe justo para probar esa rama con dos párrafos de unos 800 caracteres.

`agruparParrafos` separa por líneas en blanco y va juntando párrafos mientras el total no pase de 1200. Dos detalles del código: el largo del encabezado no se cuenta, y un párrafo solo que ya pasa de 1200 queda entero, sin cortarse. Para políticas escritas con párrafos normales está bien. Para documentos con párrafos enormes, necesitarías cortar también por oraciones.

### Por qué el encabezado
La sección "Productos en oferta" empieza con "Los productos comprados en oferta...": se entiende sola. Pero "Medidas de los polerones" es solo una tabla de tallas y números. Los números casi no aportan significado a un embedding, y sin el encabezado el fragmento no diría ni que es de polerones. A esta técnica se le suele llamar encabezado contextual: repites en cada pedazo el contexto que da su ubicación en el documento.

El encabezado también entra en el embedding, y eso tiene efectos. Con el mock, todos los fragmentos de "Cambios y devoluciones" suman las raíces `cambi` y `devol` por el título. Cualquier pregunta que diga "cambiar" se acerca un poco a los cinco, aunque hablen de otra cosa. En la 5a.7 se nota: para una pregunta sobre ofertas, los tres primeros resultados son de ese documento. Es casi siempre lo que quieres (acerca al documento correcto), pero también explica por qué el segundo y el tercero no responden la pregunta.

Además, el encabezado es la fuente que el modelo cita. `buscar` devuelve aparte el `titulo` del documento, y el texto ya trae la sección.

### Cómo elegir el tamaño
No hay un número correcto. Hay un equilibrio:
- **Muy grande:** mezcla temas, el embedding se diluye y el modelo recibe texto que no necesita.
- **Muy chico:** pierde contexto. "Hasta 10 días hábiles" sin "zonas extremas" no responde nada.

Como referencia gruesa, un token son unos 3 a 4 caracteres en español, así que 1200 caracteres son unos 300 a 400 tokens. Es un tope, no un objetivo: la estructura del documento manda primero.

La forma seria de elegir es medir. Arma 15 o 20 preguntas reales y anota qué fragmento debería responder cada una. Para cada configuración de fragmentos, revisa en cuántas preguntas ese fragmento sale entre los 4 primeros. Cambia una cosa a la vez: tamaño, encabezado o forma de corte.

### Alternativas
- **Ventanas fijas** de N caracteres o tokens, con traslape (por ejemplo, 10 a 20 % repetido entre pedazos). Funciona con cualquier texto, pero corta en la mitad de una idea. El traslape lo compensa a cambio de guardar texto repetido.
- **Corte recursivo:** intenta por secciones, si no cabe por párrafos, luego por oraciones y al final por palabras. Es la generalización de lo que hacemos aquí.
- **Por oraciones:** la guía de RAG del AI SDK corta por puntos. Da pedazos muy chicos, buenos para frases sueltas y malos para tablas o listas.
- **Corte semántico:** compara embeddings de oraciones vecinas y corta donde cambia el tema. Es más caro y más difícil de depurar.

Cortar por las secciones `##` funciona aquí porque las políticas las escribimos nosotros. Si mañana indexas PDF de proveedores, sin estructura, vas a necesitar alguna de estas alternativas.

### Errores típicos
- Un documento sin secciones `##` no genera fragmentos y nunca aparece en las búsquedas. No hay error: simplemente no se encuentra.
- Una nota importante escrita con `> ` no se indexa. Si el asistente "no sabe" algo que está en el archivo, revisa si quedó en una cita o antes del primer `##`.
- Un `# ` mal puesto (por ejemplo, `#Despacho` sin espacio) deja el documento como `Sin título`, y todos sus fragmentos se citan así.

### Para leer más
- https://ai-sdk.dev/cookbook/guides/rag-chatbot
- https://ai-sdk.dev/docs/ai-sdk-core/embeddings
