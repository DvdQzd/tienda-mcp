# 3.4 El modelo decide, el código ejecuta

> Módulo 3 · Salida estructurada · 10 min · código: rama `modulo-03`

**Objetivo:** crear `POST /asistente/buscar`: el modelo convierte el mensaje en filtros y `ProductosService.filtrar()` busca con ellos, con código determinista.

## Antes de grabar
- Estado de partida: el código como quedó al final de 3.3.
- Sin Docker. Dos `.env` listos para alternar:
  - `AI_PROVIDER=mock` (para la primera parte).
  - Un proveedor real con `AI_MODEL` y su key (para la segunda). Anthropic, OpenAI o Google: con OpenAI, `extraer()` desactiva el modo estricto (lección 3.2), así que los filtros opcionales funcionan igual.
- Archivos abiertos: `src/productos/productos.service.ts`, `src/asistente/asistente.module.ts`, `src/asistente/asistente.controller.ts`.

## En pantalla
1. `src/productos/productos.service.ts`: agregar `filtrar()` antes de `opciones()` y la interfaz `FiltrosProducto` fuera de la clase:
   ```typescript
   // Filtro exacto y determinista: lo que el modelo "entendió" se aplica aquí, con código.
   filtrar(filtros: FiltrosProducto): Producto[] {
     return PRODUCTOS.filter(
       (p) =>
         (!filtros.categoria || p.categoria === filtros.categoria) &&
         (!filtros.color || p.color === filtros.color) &&
         (!filtros.talla || p.talla === filtros.talla) &&
         (filtros.precioMaxClp === undefined || p.precioClp <= filtros.precioMaxClp) &&
         (!filtros.soloConStock || p.stock > 0),
     ).sort((a, b) => a.precioClp - b.precioClp);
   }
   ```
   ```typescript
   export interface FiltrosProducto {
     categoria?: Producto['categoria'];
     color?: string;
     talla?: Producto['talla'];
     precioMaxClp?: number;
     soloConStock?: boolean;
   }
   ```
2. `src/asistente/asistente.module.ts`: importar `ProductosModule` (que ya exporta `ProductosService`):
   ```typescript
   // LlmModule es global: no hace falta importarlo aquí.
   // ProductosModule sí, para usar ProductosService en la búsqueda.
   @Module({
     imports: [ProductosModule],
     controllers: [AsistenteController],
   })
   export class AsistenteModule {}
   ```
3. `src/asistente/asistente.controller.ts`: importar `ProductosService` y `crearSchemaFiltros`, inyectar `private readonly productos: ProductosService` en el constructor y agregar las instrucciones:
   ```typescript
   const INSTRUCCIONES_FILTROS = `Convierte el mensaje de un cliente de una tienda chilena de poleras
   y polerones en filtros de búsqueda. Completa solo lo que el cliente dijo; no adivines.`;
   ```
4. El endpoint (versión de esta lección; el plan B se agrega en 3.5):
   ```typescript
   // El modelo entiende el mensaje y devuelve filtros; el código busca con ellos.
   @Post('buscar')
   @HttpCode(200)
   async buscar(@Body(new ZodValidationPipe(preguntaSchema)) { pregunta }: PreguntaDto) {
     const schema = crearSchemaFiltros(this.productos.opciones());
     const filtros = await this.llm.extraer({ schema, instrucciones: INSTRUCCIONES_FILTROS, texto: pregunta });
     return { entendido: true, filtros, productos: this.productos.filtrar(filtros) };
   }
   ```
5. Con `AI_PROVIDER=mock`, levantar `npm run start:dev` y probar:
   ```bash
   curl -X POST localhost:3000/asistente/buscar -H 'content-type: application/json' \
     -d '{"pregunta":"Busco un polerón gris talla L por menos de 35 lucas"}'
   ```
   Resultado: `filtros` = `{ categoria: "poleron", color: "gris", talla: "L", precioMaxClp: 35000, soloConStock: true }` y un solo producto, `PLN-GRI-L`.
6. Con el mock, una frase que no sabe leer: `{"pregunta":"¿tienen algo plomo?"}`. Resultado: `filtros` = `{ soloConStock: true }` y vuelven los 6 productos con stock. El mock no sabe que plomo es gris.
7. Cambiar el `.env` al proveedor real, reiniciar `npm run start:dev` (el modo watch no relee el `.env`) y repetir «¿tienen algo plomo?». Resultado esperado: `color: "gris"` y los polerones `PLN-GRI-L` y `PLN-GRI-XL`.
8. Con el modelo real: `{"pregunta":"polera blanca talla M, aunque esté agotada"}`. Resultado esperado: `soloConStock: false` y aparece `POL-BLA-M`, que tiene stock 0. (Con un modelo real el resultado puede variar un poco entre corridas.)

## Decir sí o sí
- El modelo solo decide qué pidió la persona. Comparar precios, revisar stock y ordenar lo hace `filtrar()`, con código: nada se filtra «a ojo» del modelo.
- La respuesta incluye los `filtros` que entendió el modelo: sirven para depurar y para que el frontend muestre «buscando: polerón gris, talla L».
- Si se te olvida importar `ProductosModule` en `AsistenteModule`, Nest no levanta: no puede resolver `ProductosService` en el constructor del controlador.
- El mock entiende solo palabras literales; la diferencia con el modelo real («plomo», «aunque esté agotada») es justamente lo que aporta el modelo.
- Un mensaje sin filtros («hola») devuelve todo el catálogo con stock: el modelo no falló, simplemente no había nada que filtrar.

## Cierre
- Comprobación: `npx tsc --noEmit` sin errores y el primer `curl` (con mock) devuelve `PLN-GRI-L`.
- Siguiente: ¿qué pasa si el modelo responde algo que no cumple el schema? Hoy sale como un error 502. En 3.5 lo arreglamos.

## A fondo

### Un request de punta a punta
Sigue «Busco un polerón gris talla L por menos de 35 lucas» por todo el código, con `AI_PROVIDER=mock`:

1. `ZodValidationPipe(preguntaSchema)` valida el body. Si falta `pregunta`, responde 400 antes de tocar el modelo.
2. `crearSchemaFiltros(this.productos.opciones())` arma el schema con los enums del catálogo.
3. `this.llm.extraer(...)` llama a `generateText` con `Output.object`. El mock devuelve `{"categoria":"poleron","color":"gris","talla":"L","precioMaxClp":35000,"soloConStock":true}` y Zod lo valida.
4. `this.productos.filtrar(filtros)` recorre los 7 productos y deja solo `PLN-GRI-L`.
5. Nest serializa `{ entendido, filtros, productos }` como JSON con status 200.

El paso 3 tarda lo que tarde el proveedor, normalmente segundos. El paso 4 tarda microsegundos. Toda la parte que tiene que ser exacta (precios, stock, orden) está en el paso barato y determinista.

### `filtrar()` condición por condición
Cada condición tiene la forma "si no hay filtro, pasa; si lo hay, compara":

- `!filtros.categoria || p.categoria === filtros.categoria`: sin categoría, pasa todo.
- `filtros.precioMaxClp === undefined || p.precioClp <= filtros.precioMaxClp`: aquí se compara con `undefined` y no con `!`. Con `!`, un `0` contaría como "sin filtro". El schema ya prohíbe el 0, pero `filtrar()` no depende de eso.
- `!filtros.soloConStock || p.stock > 0`: solo excluye lo agotado si `soloConStock` es `true`. Si viene `undefined`, muestra todo, incluido lo agotado. Por el endpoint nunca llega `undefined`, porque Zod aplica el `default(true)`. Pero si llamas `filtrar({})` directo, aparece `POL-BLA-M`, que tiene stock 0.

El `.sort((a, b) => a.precioClp - b.precioClp)` ordena por precio, de menor a mayor. `Array.prototype.sort` es estable desde ES2019: los empates conservan el orden del arreglo. Por eso `PLN-GRI-L` sale antes que `PLN-GRI-XL`, los dos a 29.990, y el test de 3.6 puede compararlos en orden.

Ejemplo con modelo real: «polera blanca talla M, aunque esté agotada». Lo esperable es `{ categoria: 'polera', color: 'blanco', talla: 'M', soloConStock: false }`. Con `soloConStock: false` la última condición deja pasar todo, y sale `POL-BLA-M`. Con el mock, en cambio, «blanca» no coincide con `blanco` y «agotada» no cambia nada: sale `{ categoria: 'polera', talla: 'M', soloConStock: true }` y `POL-NEG-M`.

### Dos tipos para los filtros
`FiltrosBusqueda` sale de `z.infer` del schema. `FiltrosProducto` es una interfaz escrita a mano en `productos.service.ts`. El controlador pasa uno donde se espera el otro, y TypeScript lo acepta porque los tipos son estructurales: `FiltrosBusqueda` tiene campos compatibles con los de `FiltrosProducto`.

¿Por qué no usar el mismo tipo? Para que `ProductosService` no dependa del asistente ni de Zod. Mañana `filtrar()` puede usarlo un controlador HTTP normal con query params, sin modelo.

### La inyección en Nest
`ProductosModule` declara `providers: [ProductosService]` y `exports: [ProductosService]`. `AsistenteModule` lo importa, y entonces el controlador puede pedir `ProductosService` en su constructor. Nest crea una sola instancia y la comparte. `LlmService` no necesita import porque `LlmModule` es `@Global()`.

Si olvidas el import, Nest 12 no arranca y el mensaje dice exactamente qué falta:

```text
Nest can't resolve dependencies of the AsistenteController (LlmService, ?). Please make sure that the argument ProductosService at index [1] is available in the AsistenteModule module.
```

El `?` marca la dependencia que no encontró, y `index [1]` es su posición en el constructor.

### `@HttpCode(200)`
En Nest, un `@Post()` responde 201 por defecto, porque POST suele crear algo. `/buscar` no crea nada: es una consulta que usa POST porque el texto va en el body. Por eso se fuerza 200, igual que en `/preguntar`.

### Por qué no dejar que el modelo filtre
La alternativa obvia es mandarle el catálogo en el prompt y pedirle los SKUs que calzan. Con 7 productos funcionaría casi siempre. Tiene costos que crecen con la tienda:

- Los tokens de entrada crecen con el catálogo, en cada búsqueda.
- El modelo puede inventar un SKU o equivocarse comparando 29.990 con 35.000.
- El resultado puede cambiar entre dos llamadas iguales, y no se puede testear con un `expect` exacto.

Con este diseño el modelo hace una sola cosa, traducir lenguaje a filtros. El código hace lo que tiene que ser exacto. Además, la respuesta incluye `filtros`, así que cuando algo sale raro ves de inmediato si el modelo entendió mal o si el filtro está mal.

### Errores típicos
- **Cambias el `.env` y no pasa nada.** `npm run start:dev` vigila archivos `.ts`, no el `.env`. Reinicia el servidor.
- **«hola» devuelve 6 productos.** No es un error: sin filtros, `filtrar()` devuelve todo lo que tiene stock.
- **Respuesta 504.** `extraer()` usa `timeout: 30_000`. Si el proveedor tarda más, el `LlmErrorFilter` del módulo 2 responde 504.
- **Con OpenAI y modo estricto, 502 «Revisa AI_MODEL».** Es el 400 por el schema sin `required` (lección 3.2). Revisa que siga `strictJsonSchema: false`.

### Para leer más
- https://docs.nestjs.com/modules
- https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data
