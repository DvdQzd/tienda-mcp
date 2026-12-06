# Módulo 9 · Proyecto final: agente de postventa

Al terminar, el cliente consulta su pedido demostrando que es suyo (número + correo), pide un cambio o una devolución, la política se aplica en el código, la solicitud queda pendiente (una por pedido), el equipo la resuelve desde Claude por MCP o por REST y el cliente recibe el aviso por una cola. Todo con trazas, límites y evals. Formato: guiado paso a paso, igual que los módulos anteriores. Punto de partida: rama `modulo-08`. Código final: rama `modulo-09`, con 144 tests pasando (23 nuevos en `test/postventa.spec.ts`). Duración total: unos 102 minutos.

**El modelo conversa; el código y una persona deciden.**

```mermaid
flowchart TB
  subgraph cliente["Cliente · en POST /postventa/chat"]
    direction LR
    A["Pedido + correo"] --> B["Agente postventa"] --> C["solicitar_postventa"] --> D["reglas.ts decide"] --> E["Solicitud pendiente"]
  end
  subgraph equipo["Equipo · en Claude por MCP o por REST"]
    direction LR
    F["Persona resuelve"] --> G["Aprobada o rechazada<br/>+ aviso pendiente, en la misma transacción"] --> H["Cola notificaciones"] --> I["Plantilla, sin IA"] --> J["Correo al cliente"]
  end
  cliente -->|"una pendiente por pedido"| equipo
  classDef decide fill:#fde68a,stroke:#b45309,stroke-width:3px,color:#111
  class D,F decide
```

Las dos cajas destacadas son las que deciden: `reglas.ts` (dentro de `solicitar_postventa`) y una persona del equipo (`resolver_solicitud` por MCP o `POST /postventa/solicitudes/:id/resolver`). El modelo conversa con el cliente y le explica, pero ninguna decisión depende de lo que responda. Si `reglas.ts` dice que no corresponde, no se crea nada y el agente recibe la razón. Al crearse la solicitud también sale un aviso «Recibimos tu solicitud» por la misma cola (no está dibujado para no cruzar las filas).

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [9.1 El proyecto: un agente de postventa](01-el-proyecto-un-agente-de-postventa.md) | 6 min | Qué se construye y qué se reutiliza |
| [9.2 Pedidos en la base](02-pedidos-en-la-base.md) | 12 min | Migración, entidades, fechas y pedidos de demo |
| [9.3 Verificar al cliente en el código](03-verificar-al-cliente-en-el-codigo.md) | 10 min | `buscarPedido` y `consultar_pedido` con número y correo |
| [9.4 La política la decide el código](04-la-politica-la-decide-el-codigo.md) | 12 min | `evaluarSolicitud` en `reglas.ts` y sus casos borde |
| [9.5 Crear la solicitud](05-crear-la-solicitud.md) | 10 min | Pendiente, sin duplicados, con la razón si no corresponde |
| [9.6 El agente de postventa](06-el-agente-de-postventa.md) | 10 min | Instrucciones, tres herramientas, memoria y `POST /postventa/chat` |
| [9.7 Avisar al cliente en segundo plano](07-avisar-al-cliente-en-segundo-plano.md) | 14 min | Worker, plantillas y correos que no se duplican ni se pierden si Redis falla |
| [9.8 El equipo resuelve desde Claude](08-el-equipo-resuelve-desde-claude.md) | 12 min | REST y MCP con rol `equipo`, una sola resolución y quién resolvió |
| [9.9 Evals y red team del agente](09-evals-y-red-team-del-agente.md) | 10 min | Casos de postventa y lectura de las trazas |
| [9.10 Cierre: antes de producción](10-cierre-antes-de-produccion.md) | 6 min | Lista de verificación y el patrón para otros dominios |

## Para grabar

- Las lecciones 9.2 a 9.9 construyen el código paso a paso desde `modulo-08`; no hay una rama por lección. Si necesitas el archivo terminado, cópialo con `git show modulo-09:<ruta>`.
- Las fechas de entrega de los pedidos de demo se recalculan en cada arranque, así que el demo funciona cualquier día. Las solicitudes y los avisos de tomas anteriores sí quedan: antes de la primera toma de la 9.6, bórralos (una solicitud pendiente de otra toma cambia la respuesta del agente). Después no: la 9.7 y la 9.8 siguen con las solicitudes que crea la 9.6 y la 9.7. `npm run evals` (9.9) los limpia solo.

```bash
docker compose exec db psql -U postgres -d tienda -c "DELETE FROM solicitudes_postventa; TRUNCATE notificaciones;"
```

## Conceptos del módulo

**Prerrequisitos de conocimiento:** los módulos 1 a 8 (en especial herramientas y `LlmService.conversar` del 5, colas con BullMQ del 6, MCP con OAuth y roles del 7, y trazas y evals del 8), SQL básico (`INSERT`, `UPDATE`, transacciones) y async/await en TypeScript.

- **El modelo conversa, el código decide (9.1, 9.3, 9.4):** la verificación y las reglas con consecuencias van en código determinista y probado; el prompt solo orienta. Lo que el modelo ve, el usuario puede llegar a verlo.
- **Un agente por trabajo y mínimo privilegio (9.1, 9.6):** el agente de postventa tiene tres herramientas y ninguna para aprobar; lo que no está en su lista no lo puede hacer.
- **Índice único parcial (9.2, 9.5):** `solicitudes_una_pendiente` permite una sola fila `pendiente` por pedido; Postgres hace esperar al segundo `INSERT` y lo rechaza con `23505`.
- **Fechas sin hora y zona horaria (9.2, 9.4):** `entregado_en` es `date`; «hoy» se calcula en `America/Santiago` con `Intl.DateTimeFormat`, y los días se restan en UTC para evitar el horario de verano.
- **Siembra con fechas relativas (9.2):** `PedidosSeed.sembrar()` recalcula las entregas desde hoy en cada arranque, para que el demo y los evals den siempre el mismo resultado.
- **Verificación con número y correo (9.3):** `buscarPedido` devuelve `null` en los dos casos de falla, con el mismo mensaje, para no revelar qué pedidos existen.
- **Salida explícita para el modelo (9.3):** `resumen()` arma a mano lo que ve el modelo, sin correo ni ids internos.
- **Reglas como función pura (9.4):** `evaluarSolicitud` recibe `hoy` como parámetro; el orden de las reglas define la razón que se le explica al cliente.
- **Carrera y `23505` (9.5):** `findOneBy` cubre el caso normal; el índice y el `catch` de `QueryFailedError` cubren dos solicitudes simultáneas y devuelven `yaExiste`.
- **Memoria compactada y `maxPasos` (9.6):** los resultados de herramientas de turnos anteriores se omiten; con 6 pasos sin terminar, la respuesta queda `completa: false`.
- **Patrón outbox (9.7, 9.8):** `avisos_pendientes` se escribe en la misma transacción que la solicitud o su resolución; `avisar()` intenta encolar con tope de 2 segundos y el relevo de cada minuto recupera lo que falte.
- **Al menos una vez e idempotencia (9.7):** un aviso puede procesarse dos veces; `jobId` fijo, `referencia` única con `ON CONFLICT DO NOTHING` y una transacción en el worker evitan el correo duplicado.
- **Ciclo de vida de Nest (9.2, 9.7, 9.10):** `onApplicationBootstrap` siembra y arranca el relevo; `onModuleDestroy` lo detiene; `enableShutdownHooks()` conecta todo con `SIGTERM`.
- **`UPDATE` condicionado (9.8):** `WHERE id = $1 AND estado = 'pendiente'` hace que solo una resolución gane; la otra recibe 409.
- **Roles MCP que fallan cerrado y autoría desde el token (9.8):** `@ToolRoles([ROL_EQUIPO])` oculta y bloquea herramientas; `resuelta_por` sale de `ctx.getUser()`, nunca de un argumento del modelo.
- **Prompt injection indirecta (9.8, 9.9):** `motivoDelCliente` es texto de un desconocido que lee el Claude del equipo; se marca como dato y una persona confirma la acción.
- **Evals por regla y con juez (9.9):** `noContiene` y `prohibidas` miden lo que protege el código; el juez mide lo que depende del modelo. Los datos de demo se reinician antes de cada corrida.
- **Antes de producción (9.10):** precios, `TRUST_PROXY`, `OAUTH_STORE=postgres`, límites, retención de datos, correo real con idempotencia y `SEMBRAR_DATOS_DEMO=false`. Dos límites conocidos: el contador del throttler es por instancia y hay gasto (streams cortados, pasos antes de un error, embeddings) que no llega a `uso_diario` ni a las trazas.
