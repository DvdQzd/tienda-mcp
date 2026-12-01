# 7.6 Resources y prompts

> Módulo 7 · MCP en producción · 10 min · código: rama `modulo-07`

**Objetivo:** exponer cada política como resource (`politica://{slug}`) y una plantilla de respuesta como prompt (`responder_cliente`).

## Antes de grabar
- Código como quedó al final de 7.5, `docker compose up -d`, app corriendo.
- MCP Inspector conectado con el `TOKEN` de 7.3 (o en modo desarrollo, sin `GITHUB_CLIENT_ID` y sin token: resources y prompts no tienen rol).
- Abiertos: `src/documentos/documentos.service.ts`, `src/documentos/documentos.mcp.ts` y la carpeta `docs/politicas/`.

## En pantalla
1. Lámina con las tres capacidades y quién decide: tool → el modelo; resource → el usuario o la app; prompt → el usuario, desde el menú del cliente.
2. `src/documentos/documentos.service.ts`, dos métodos nuevos:
   - `leer(slug)`: valida el slug con `/^[a-z0-9-]+$/` **antes** de armar la ruta, y devuelve `null` si no calza o si el archivo no existe.
   - `listar()`: los `.md` de la carpeta de políticas, sin extensión y ordenados.
3. `src/documentos/documentos.mcp.ts`, el resource:
   ```ts
   @ResourceTemplate({
     name: 'politica',
     title: 'Política de la tienda',
     uriTemplate: 'politica://{slug}',
     description: 'Una política completa: despacho, cambios-y-devoluciones, cuidado-de-prendas, guia-de-tallas o medios-de-pago.',
     mimeType: 'text/markdown',
   })
   ```
   Si `leer()` devuelve `null`, lanza `RpcException` con las políticas disponibles. Si no, `{ contents: [{ uri, mimeType: 'text/markdown', text }] }`.
4. El prompt `@Prompt({ name: 'responder_cliente', ... })` con un parámetro `mensaje` (Zod) que devuelve un mensaje de rol `user`: usar las herramientas, no inventar datos, responder en español de Chile y citar la política.
5. Inspector → Resources → Resource Templates → `politica://{slug}` con `despacho` → el markdown que empieza con «# Despacho».
6. Mismo template con `..%2F..%2F.env` (la barra codificada, para que calce con la plantilla) → error «No existe la política "…". Disponibles: cambios-y-devoluciones, cuidado-de-prendas, despacho, guia-de-tallas, medios-de-pago». Verificar al grabar cómo codifica el Inspector lo que escribes: el test de 7.9 cubre este caso.
7. Inspector → Prompts → `responder_cliente` con `mensaje: ¿Llega a Arica?` → el mensaje armado con las instrucciones y la pregunta al final.

## Decir sí o sí
- Quién decide es lo que distingue las tres capacidades: una tool la elige el modelo, un resource lo adjunta el usuario o la app, y un prompt lo elige el usuario desde el menú del cliente.
- Cualquier parámetro que termina en una ruta de archivo se valida antes de usarlo. Aquí el slug solo puede tener minúsculas, números y guiones, así que `../../.env` nunca llega a `readFile`.
- Los errores que el cliente tiene que ver se lanzan con `RpcException`. Un `Error` común llega como «Internal server error».
- El prompt no llama al modelo: solo arma el mensaje. El cliente lo manda con las herramientas disponibles, así la respuesta sale con datos reales de stock y políticas.

## Cierre
- `npx tsc --noEmit` sin errores, y en el Inspector se lee `politica://despacho` y se obtiene `responder_cliente`. Con esto el servidor está completo. En la próxima lección lo preparamos para vivir detrás del proxy de una plataforma.
