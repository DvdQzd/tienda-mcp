# 3.6 Tests de salida estructurada

> Módulo 3 · Salida estructurada · 8 min · código: rama `modulo-03`

**Objetivo:** cubrir `extraer()` y `/asistente/buscar` con tests que simulan respuestas buenas, malas y corregidas, sin llamar a ningún proveedor.

## Antes de grabar
- Estado de partida: el código como quedó al final de 3.5. Al terminar esta lección el código es igual a la rama `modulo-03`.
- Sin Docker y sin servidor corriendo: los tests usan `MockLanguageModelV4` de `ai/test` y no llaman a ningún proveedor. Ojo: `buscar.spec.ts` levanta `AppModule`, que valida el `.env` si existe; déjalo válido (lo más simple, `AI_PROVIDER=mock`).
- Se crean `test/extraer.spec.ts` y `test/buscar.spec.ts` (copiar de la rama `modulo-03` y recorrerlos; no hace falta tipearlos completos en cámara).

## En pantalla
1. `test/extraer.spec.ts`: el helper `respuesta(text)`, que arma lo que devolvería un proveedor con ese texto. El schema de prueba es chico: `talla` (enum S a XL) y `precioMaxClp`.
2. Recorrer los 5 tests de `LlmService.extraer`:
   - Devuelve el objeto cuando el modelo cumple el schema.
   - Envía el schema al modelo como formato JSON: `modelo.doGenerateCalls[0].responseFormat` tiene `type: 'json'` y el enum de tallas.
   - Si la primera respuesta no cumple, pide corregir y usa la segunda. Aquí está la clave: `doGenerate` recibe un **arreglo** de respuestas (`{"talla":"XXL"}` y después `{"talla":"XL"}`), y el test revisa que en la segunda llamada el penúltimo mensaje sea del `assistant` y el último contenga «no cumple el formato».
   - Si nunca cumple, lanza `ExtraccionFallidaError` con `respuestaDelModelo: 'tampoco'` y el modelo se llamó exactamente 2 veces.
   - Un `APICallError` (401, API key inválida) sale tal cual: no se reintenta como error de formato.
3. `test/buscar.spec.ts`, primero los 2 tests unitarios de `ProductosService.filtrar` (sin modelo): filtra y ordena por precio; `soloConStock` deja fuera lo agotado.
4. Después los 3 tests de `POST /asistente/buscar`, con la app completa y el modelo reemplazado con `overrideProvider(LLM_MODEL)`, igual que en los tests del módulo 2 (`test/asistente.spec.ts`):
   - Usa los filtros que entiende el modelo y devuelve `PLN-GRI-L` y `PLN-GRI-XL`.
   - El schema que recibe el modelo solo tiene los colores del catálogo: `"enum":["negro","blanco","gris","azul"]`.
   - Si el modelo responde `???` dos veces, la API responde 200 con `entendido: false`, `productos: []` y una `sugerencia`.
5. Terminal: `npm test`. Resultado: `Test Files  5 passed (5)` y `Tests  21 passed (21)` (los 11 del módulo 2 más 10 nuevos).

## Decir sí o sí
- `MockLanguageModelV4` acepta un arreglo de respuestas: la primera llamada recibe la primera, la segunda la segunda. Así se prueba el camino «mala y después buena» sin un modelo real.
- `doGenerateCalls` guarda lo que el AI SDK le mandó al modelo: con eso se verifica que la segunda llamada incluya la respuesta anterior y el pedido de corrección, y que el schema solo traiga los colores del catálogo.
- Se testea el contrato, no la inteligencia del modelo: que el código reaccione bien a respuestas buenas, malas y a errores del proveedor. Si el modelo entiende bien «plomo» se mide con evals, en el módulo 8.
- Estos tests no gastan tokens y corren en segundos, igual que los del módulo 2.

## Cierre
- Comprobación: `npm test` con 21 tests en verde y `npx tsc --noEmit` sin errores. El código queda igual a la rama `modulo-03`.
- Siguiente: hasta ahora el modelo devuelve datos y el código decide qué hacer con ellos. En el módulo 4 el modelo pide ejecutar herramientas (tool calling), y otra vez es el código el que decide cuáles existen y las ejecuta.
