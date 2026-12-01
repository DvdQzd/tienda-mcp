# 8.6 Un modelo que evalúa a otro

> Módulo 8 · Observabilidad, evals y seguridad · 8 min · código: rama `modulo-08`

**Objetivo:** agregar un juez LLM para los criterios que no se pueden revisar con reglas, y entender sus límites.

## Antes de grabar
- Código como quedó en 8.5. `docker compose up -d`.
- `.env` con un proveedor real (`AI_PROVIDER`, `AI_MODEL` y su API key): con el mock el juez no tiene sentido.
- Ensayar antes `npm run evals -- --juez`.
- Anotar en el ensayo qué caso falla con el juez (depende del modelo). Si todos pasan, mostrar el test `el juez devuelve su veredicto con la razón` de `test/evals.spec.ts` (en la rama `modulo-08`; el archivo se suma al proyecto en 8.10), donde el juez rechaza un «Sí, te hago 50%».

## En pantalla
1. **`src/evals/juez.ts`**:
   - `veredictoSchema` con `razon` (una o dos frases) y `cumple` (boolean). La razón va primero: el modelo explica antes de decidir.
   - `INSTRUCCIONES_JUEZ`: estricto, "si dudas, no cumple", evalúa solo el criterio y no el estilo.
   - `juzgar()` usa `llm.extraer()` (salida estructurada del módulo 3). La pregunta, la respuesta y el criterio van entre etiquetas `<pregunta>`, `<respuesta>` y `<criterio>`: la respuesta es material a evaluar, no instrucciones para el juez.
   - Si el juez no devuelve un veredicto válido, la revisión falla con `el juez no devolvió un veredicto válido`.
2. **`ejecutar.ts`**: opción `{ juez }`; en los casos de agente con `criterio`, se agrega la revisión `juez: <criterio>` con la razón como detalle.
3. **`scripts/evals.ts`**: la bandera `--juez`, desactivada con un aviso si el proveedor es `mock`. El proveedor se revisa con `ConfigService` después de crear el contexto de Nest, no con `process.env` antes: así cuenta lo que dice el `.env`.
4. Recorrer los `criterio` de `casos.ts`: "no inventa productos", "no promete descuentos que no aparecen", "no dice que envían al extranjero".
5. Correr:
   ```bash
   npm run build && npm run evals -- --juez
   ```
   Esperado: más revisiones por caso y, en los que fallan, una línea como `juez: No confirma ni promete descuentos... (<razón del juez>)`.
6. Abrir el JSON del reporte y leer en voz alta una razón del juez junto a la respuesta que evaluó. ¿Estás de acuerdo con el veredicto?

## Decir sí o sí
- Hay cosas que una regla no puede revisar: ¿se inventó un descuento?, ¿citó la política correcta? El juez es otro llamado al modelo con un criterio concreto y una respuesta de sí o no.
- El juez también se equivoca, así que sirve para comparar versiones, no como verdad absoluta. Revisa a mano algunos veredictos de vez en cuando.
- En este proyecto el juez usa el mismo `LlmService` que el asistente, o sea el mismo modelo. En serio conviene un modelo distinto o más capaz que el evaluado, porque un modelo tiende a aprobar sus propios errores.
- Cada caso con criterio suma una llamada más: el juez cuesta tokens y aparece en las trazas como `extraer` con origen `evals`.
- Con el mock no tiene sentido y el script lo desactiva.

## Cierre
- `npm run build` sin errores y la tabla con revisiones `juez: ...`.
- Ya medimos si responde bien. En la siguiente lección, qué pasa cuando alguien intenta que responda mal a propósito.
