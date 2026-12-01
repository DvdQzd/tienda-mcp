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
