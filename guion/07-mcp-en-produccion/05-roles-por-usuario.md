# 7.5 Roles por usuario

> Módulo 7 · MCP en producción · 8 min · código: rama `modulo-07`

**Objetivo:** que `ajustar_stock` exista en MCP, pero solo la vean y la usen los usuarios de GitHub del equipo.

## Antes de grabar
- Código como quedó al final de 7.4, `docker compose up -d`.
- El `TOKEN` de 7.3 (de tu cuenta de GitHub) y el MCP Inspector.
- Abiertos: `src/mcp/mcp-acceso.guard.ts`, `src/productos/productos.mcp.ts`, `src/config/env.ts` y `.env`.

## En pantalla
1. `src/config/env.ts`: `EQUIPO_GITHUB: z.string().default('')`. En `.env` y `.env.example`: `EQUIPO_GITHUB=` (usuarios separados por coma). Por ahora vacío.
2. `src/mcp/mcp-acceso.guard.ts`: `export const ROL_EQUIPO = 'equipo'`, inyectar `ConfigService` y, después del `canActivate` del JWT, tomar `request.user`, comparar su `username` (en minúsculas) con la lista de `EQUIPO_GITHUB` y asignar `usuario.roles = esEquipo ? [ROL_EQUIPO] : []`. De paso, actualizar los comentarios de la clave compartida: en `src/common/acceso.service.ts`, «MCP no la usa: desde el módulo 7 tiene usuarios reales con OAuth»; en `env.ts`, sobre `STAFF_API_KEY`, que habilita lo que escribe en la API y el chat, y que MCP usa OAuth.
3. `src/productos/productos.mcp.ts`: la herramienta nueva.
   ```ts
   @Tool({
     name: 'ajustar_stock',
     description: DEFINICIONES.ajustar_stock.descripcion,
     parameters: DEFINICIONES.ajustar_stock.schema,
     annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
   })
   @ToolRoles([ROL_EQUIPO])
   ```
   El método recibe además `@Ctx() ctx: McpContext` y saca quién lo pide del token: `ctx.getUser<{ username?: string }>()?.username`. El motivo queda como `` `${motivo} (por ${usuario}, vía MCP)` ``. El `try/catch` convierte `NotFoundException` y `BadRequestException` en `isError: true` con el mensaje, para que el modelo lo lea y corrija. Actualizar el comentario de arriba de la clase, y el de dentro del método: quién lo pidió «queda en el motivo del ajuste (se ve en el log)».
4. Inspector con el `TOKEN` → List Tools: no aparece `ajustar_stock` (tu usuario no está en la lista).
5. `.env`: `EQUIPO_GITHUB=<tu-usuario>`. Reiniciar. Inspector, mismo `TOKEN` → List Tools: ahora aparece `ajustar_stock`, con `destructiveHint: true`. Llamarla con `sku: POL-NEG-M`, `cantidad: 5`, `motivo: llegó mercadería` → la respuesta trae el producto con 5 unidades más, y en el log de Nest: `Stock POL-NEG-M: +5 (llegó mercadería (por <tu-usuario>, vía MCP))`.
6. Modo desarrollo: comentar `GITHUB_CLIENT_ID` en `.env` y reiniciar, Inspector sin token → `ajustar_stock` no aparece. Volver a descomentar.

## Decir sí o sí
- Es la misma idea del módulo 4 (lo que no te corresponde ni siquiera aparece), ahora con usuarios reales.
- `@ToolRoles` hace dos cosas: oculta la herramienta en `tools/list` a quien no tiene el rol y rechaza la llamada si igual la intenta («requires roles: equipo»).
- Falla cerrado: sin usuario no hay rol. Por eso en modo desarrollo, sin OAuth, `ajustar_stock` tampoco aparece.
- El guard sobrescribe `roles`: solo cuenta nuestra lista, nada que venga en el perfil.
- El rol se calcula en cada request: sacar a alguien de `EQUIPO_GITHUB` y reiniciar le quita la herramienta sin esperar a que venza su token.
- Quién ajustó sale del token, no de lo que escriba el modelo: el modelo podría poner cualquier nombre en el motivo, el token no lo puede inventar.
- `destructiveHint` es una pista para que el cliente pida confirmación, no una garantía. La barrera de verdad es `@ToolRoles`.
- Ojo: el nombre de usuario de GitHub se puede cambiar, y el nombre que alguien suelta lo puede tomar otra persona. Para algo más delicado que el stock de una tienda, conviene comparar por el id numérico de GitHub.
- La API REST y el chat siguen con `x-staff-key`. El OAuth es del servidor MCP.

## Cierre
- `npx tsc --noEmit` sin errores, y el Inspector muestra `ajustar_stock` solo con tu usuario en `EQUIPO_GITHUB`. Las herramientas son una de las tres capacidades de MCP. En la próxima lección vemos las otras dos: resources y prompts.

## A fondo

### De dónde sale el usuario que ve la herramienta
1. `McpAuthJwtGuard` valida el token y deja en `request.user` el payload más campos cómodos: `username` sale de `user_data.username`, y `roles` de `user_data.roles` si existiera (si no, `[]`).
2. `McpAccesoGuard` toma ese `request.user`, normaliza `EQUIPO_GITHUB` (corta por coma, `trim`, minúsculas, descarta vacíos) y **sobrescribe** `roles` con `['equipo']` o `[]`.
3. La estrategia MCP, al atender el mensaje, lee el usuario de `req.user` (es su `resolveUser` por defecto) y se lo pasa a la autorización por herramienta y a `ctx.getUser()`.

Como el transporte es stateless, los tres pasos se repiten en cada request. Por eso sacar a alguien de `EQUIPO_GITHUB` y reiniciar le quita la herramienta en la llamada siguiente, aunque su token dure un día más.

### Qué hace @ToolRoles por dentro
`@ToolRoles(['equipo'])` guarda metadata en la herramienta (`mcp:roles`). La lee `ToolAuthorizationService` en dos momentos:

- **`tools/list`**: cada herramienta pasa por `canAccessTool()`. Si tiene roles y no hay usuario, queda fuera. Si hay usuario sin el rol, también.
- **`tools/call`**: `validateToolAccess()` lanza un error de protocolo. Sin usuario: «Tool 'ajustar_stock' requires authentication». Con usuario sin el rol: «Tool 'ajustar_stock' requires roles: equipo». Llega al cliente como error JSON-RPC (código `InvalidRequest`), no como resultado con `isError`.

El chequeo del `call` importa: un cliente puede llamar una herramienta que no vio en la lista. Ocultar no es proteger; rechazar sí.

Por defecto exige **todos** los roles listados. Con `@ToolRoles(['a', 'b'], { match: 'any' })` basta uno.

### Falla cerrado, verificado en el código
`canAccessTool()` dice: si la herramienta tiene roles o scopes y no hay usuario, `false`. En modo desarrollo el guard deja pasar sin poner `request.user`, así que no hay usuario y `ajustar_stock` no aparece. Las herramientas sin decorador sí aparecen: en el modo normal la librería confía en que el guard de la ruta ya decidió.

### Roles contra scopes
OAuth tiene scopes: permisos que el cliente pide y el usuario aprueba (`@ToolScopes` en la librería). Un rol es algo que la organización le asigna a la persona. Aquí corresponde un rol: no queremos que el cliente pueda «pedir» `ajustar_stock`, queremos que solo lo tenga quien está en la lista. Además, con `scopeValidation: 'strict'`, la librería recorta los scopes pedidos a los que conoce.

### ajustar_stock paso a paso
Con `EQUIPO_GITHUB=persona-del-equipo` y el token de `Persona-Del-Equipo`:

1. El guard compara `persona-del-equipo` con la lista en minúsculas: calza, `roles = ['equipo']`.
2. `tools/call` con `{ sku: 'POL-NEG-M', cantidad: 5, motivo: 'llegó mercadería' }`. Zod valida contra `DEFINICIONES.ajustar_stock.schema`: `cantidad` entera, entre -10.000 y 10.000 y distinta de 0; `motivo` de 3 a 200 caracteres.
3. `ctx.getUser()` devuelve el mismo `request.user`. El motivo queda «llegó mercadería (por Persona-Del-Equipo, vía MCP)». Se guarda el nombre tal como viene del token, no en minúsculas.
4. `ProductosService.ajustarStock()` hace un solo `UPDATE … SET stock = stock + 5 WHERE sku = 'POL-NEG-M' AND stock + 5 >= 0 RETURNING …`. La condición evita dejar stock negativo sin leer primero (no hay carrera entre leer y escribir). Si no afecta filas, busca el producto: no existe → `NotFoundException`; existe → `BadRequestException` con el stock actual.
5. El `catch` de la herramienta convierte esas dos excepciones en `{ content: [...], isError: true }`. El modelo lee «No se puede restar 50: POL-NEG-M tiene 3 unidades» y puede corregir. Cualquier otro error se relanza.

### Las anotaciones son pistas
`readOnlyHint`, `destructiveHint` e `idempotentHint` viajan en `tools/list` dentro de `annotations`. El cliente decide qué hacer con ellas: Claude puede pedir confirmación ante `destructiveHint: true`, pero el servidor no lo puede exigir. `idempotentHint: false` avisa que llamarla dos veces suma dos veces.

### Identificar por nombre o por id
El nombre de usuario de GitHub se puede cambiar, y uno liberado lo puede tomar otra persona. El token trae también `user_data.id`, el id numérico de GitHub (como texto), que no cambia. Para algo más delicado, la lista del equipo debería guardar ids. Ojo: `sub` en estos tokens es el `username`, no el id.

### Errores típicos
- **Agregaste tu usuario y no aparece**: no reiniciaste. `EQUIPO_GITHUB` se lee de `ConfigService`, que se carga al arrancar.
- **«requires roles: equipo» siendo del equipo**: un espacio raro o un alias distinto en `EQUIPO_GITHUB`. Compara con el `username` del token (decodifícalo como en 7.3).

### Para leer más
- https://github.com/rekog-labs/MCP-Nest/blob/main/docs/per-tool-authorization.md
- https://modelcontextprotocol.io/specification/2025-06-18/server/tools
