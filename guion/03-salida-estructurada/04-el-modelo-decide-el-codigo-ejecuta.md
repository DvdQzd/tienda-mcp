# 3.4 El modelo decide, el código ejecuta

> Módulo 3 · Salida estructurada · 10 min · código: rama `modulo-03`

**Objetivo:** crear `POST /asistente/buscar`: el modelo convierte el mensaje en filtros y `ProductosService.filtrar()` busca con ellos, con código determinista.

## Antes de grabar
- Estado de partida: el código como quedó al final de 3.3.
- Sin Docker. Dos `.env` listos para alternar:
  - `AI_PROVIDER=mock` (para la primera parte).
  - Un proveedor real con `AI_MODEL` y su key (para la segunda). Recomendado: Anthropic o Google. Con OpenAI, revisar antes que `/buscar` no responda 502 (ver hallazgo del modo estricto en la revisión del módulo).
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
