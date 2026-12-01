# Módulo 3 · Salida estructurada

Al terminar, el modelo convierte un mensaje como «busco un polerón gris talla L por menos de 35 lucas» en filtros tipados, el código busca con ellos, y la app sigue respondiendo bien aunque el modelo no cumpla el formato. Código final: rama `modulo-03`, con 23 tests pasando (13 del módulo 2 + 10 nuevos). Duración total: unos 55 minutos.

Punto de partida: rama `modulo-02`. No hace falta Docker: en este módulo todavía no hay Postgres ni Redis, el catálogo sigue en memoria.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [3.1 El texto libre no le sirve a tu código](01-el-texto-libre-no-le-sirve-a-tu-codigo.md) | 6 min | Entender por qué hace falta que el modelo responda un objeto |
| [3.2 Output.object con Zod](02-output-object-con-zod.md) | 12 min | `LlmService.extraer()`: pedir salida estructurada y recibirla tipada (y que el mock también sepa responder JSON) |
| [3.3 Un schema hecho con tus datos](03-un-schema-hecho-con-tus-datos.md) | 8 min | Armar los enums con el catálogo real para que el modelo no invente |
| [3.4 El modelo decide, el código ejecuta](04-el-modelo-decide-el-codigo-ejecuta.md) | 10 min | `/asistente/buscar`: filtros del modelo, búsqueda determinista con `filtrar()` |
| [3.5 Cuando el modelo no cumple](05-cuando-el-modelo-no-cumple.md) | 12 min | Pedir corrección una vez y tener un plan B que no sea un error |
| [3.6 Tests de salida estructurada](06-tests-de-salida-estructurada.md) | 8 min | Simular respuestas buenas, malas y corregidas: `npm test` con 23 en verde |

## Qué archivos toca cada lección

| Lección | Archivos |
| --- | --- |
| 3.1 | Ninguno (demo y REPL de Node) |
| 3.2 | `src/llm/llm.service.ts` (primera versión de `extraer`), `src/llm/modelo-mock.ts` |
| 3.3 | `src/productos/productos.service.ts` (`opciones()`), `src/asistente/filtros.schema.ts` (nuevo) |
| 3.4 | `src/productos/productos.service.ts` (`filtrar()`), `src/asistente/asistente.module.ts`, `src/asistente/asistente.controller.ts` |
| 3.5 | `src/llm/llm.service.ts` (`ExtraccionFallidaError` y el loop de corrección), `src/asistente/asistente.controller.ts` (plan B) |
| 3.6 | `test/extraer.spec.ts` y `test/buscar.spec.ts` (nuevos) |

## Diagrama: qué pasa en `POST /asistente/buscar`

```mermaid
flowchart TD
    A["POST /asistente/buscar<br/>{ pregunta }"] --> B["crearSchemaFiltros(productos.opciones())<br/>enums con los valores del catálogo"]
    B --> C["LlmService.extraer()<br/>generateText + Output.object"]
    C --> D{"¿La respuesta cumple<br/>el schema de Zod?"}
    D -- sí --> E["ProductosService.filtrar(filtros)<br/>código determinista"]
    E --> F["200 { entendido: true, filtros, productos }"]
    D -- "no (NoObjectGeneratedError)" --> G{"¿Quedan correcciones?<br/>(reintentos = 1)"}
    G -- sí --> H["Se le devuelve su respuesta + el error<br/>y se le pide corregir"]
    H --> C
    G -- no --> I["ExtraccionFallidaError"]
    I --> J["200 { entendido: false, filtros: null,<br/>productos: [], sugerencia } (plan B)"]
    C -- "error del proveedor<br/>(API key, red, 429)" --> K["LlmErrorFilter del módulo 2<br/>502 / 429"]
```

El modelo solo decide qué filtros pidió la persona; buscar, comparar precios y revisar stock lo hace el código.
