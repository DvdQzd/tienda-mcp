# 1.3 La arquitectura del curso

> Módulo 1 · Cuándo usar IA en un backend · 8 min · código: rama `modulo-01`

**Objetivo:** entender cómo encajan los services, las tres puertas (REST, asistente y MCP) y la capa de LLM.

## Antes de grabar
- El diagrama de la sección [Arquitectura de referencia](../README.md#arquitectura-de-referencia) preparado **por capas**, para ir mostrándolo de a poco (en Excalidraw o en láminas, una por paso).
- No se toca el código.

## En pantalla
1. **Los services**, al centro: `ProductosService`, `DocumentosService`, `PostventaService`. Aquí vive la lógica de negocio.
2. **Puerta REST**: los controladores de siempre (`GET /productos`). Ya existe en la rama `inicio`.
3. **Puerta MCP**: `/mcp` con los archivos `*.mcp.ts`. Un adelanto ya viene en `modulo-01`; en el módulo 7 le ponemos login con GitHub.
4. **La capa de IA**, `src/llm/`: `LlmService` y, a la derecha, el proveedor (Anthropic, OpenAI, Google o `mock`), elegido con `AI_PROVIDER` en el `.env` (módulo 2).
5. **Puerta del asistente**: `/asistente/*` le pide respuestas a `LlmService` y le pasa herramientas (`*.herramientas.ts`) que llaman a los mismos services (módulo 4).
6. **Lo que llega después**: Postgres + pgvector (módulos 5a y 5b), `EmbeddingsService` para buscar por significado (desde el 5a), Redis + BullMQ para las colas (módulo 6) y las trazas de cada llamada al modelo (módulo 8).
7. Volver al diagrama completo y marcar con el dedo las tres flechas que llegan a los services.

## Decir sí o sí
- La lógica de negocio vive en los services y nadie la duplica. REST, el asistente y MCP son **tres puertas a los mismos services**.
- Solo la capa `src/llm/` conoce al proveedor: `LlmService` le habla para generar texto (y `EmbeddingsService` para los vectores). El resto de la app no sabe si atrás hay Claude, OpenAI, Gemini o el `mock`.
- En la puerta MCP el modelo está **en el cliente** (Claude, por ejemplo): nuestro servidor solo expone herramientas y no llama a ningún modelo.
- Este diagrama es el mapa del curso: cada módulo agrega una pieza y volvemos a él al empezar.

## Cierre
- Sin código.
- Puente: «Ahora abramos el proyecto y veamos qué piezas de este diagrama ya existen».

## A fondo

### Capas y puertas

La arquitectura separa tres cosas que suelen mezclarse:

- **Lógica de negocio** (`ProductosService`, `DocumentosService`, `PostventaService`): las reglas de la tienda. Qué es "stock bajo", cómo se busca un producto, qué pedido se puede devolver. No sabe si la llamó un controlador REST, un modelo o Claude.
- **Puertas**: adaptadores que traducen un tipo de entrada a llamadas a los services. Un controlador traduce HTTP; un archivo `*.mcp.ts` traduce mensajes MCP; un archivo `*.herramientas.ts` traduce llamadas a herramientas del AI SDK.
- **Capa de IA** (`src/llm/`): el único lugar que sabe qué proveedor hay detrás.

Si mañana cambias una regla en `ProductosService.stockBajo`, cambia en las tres puertas a la vez. Esa es la razón de fondo del diagrama.

### Dónde vive el modelo en cada puerta

Es la diferencia más importante del curso, y la que más confunde al principio.

| Puerta | Quién llama al modelo | Quién paga los tokens | Quién arma el prompt |
| --- | --- | --- | --- |
| REST | Nadie | Nadie | No hay prompt |
| Asistente | Tu servidor, vía `LlmService` | Tú, con tu API key | Tú |
| MCP | El cliente (Claude, Claude Code) | Quien usa el cliente | El cliente |

En el asistente, tu servidor corre el ciclo completo: le manda al modelo la pregunta y las herramientas, ejecuta las que pide y repite. En MCP ese ciclo lo corre el cliente. Tu servidor solo responde dos preguntas: "¿qué herramientas tienes?" (`tools/list`) y "ejecuta esta con estos argumentos" (`tools/call`).

### Qué es MCP, en una frase por rol

MCP (Model Context Protocol) es un protocolo abierto para que aplicaciones con IA usen datos y herramientas externas de forma estándar. La especificación define tres roles:

- **Host**: la aplicación que usa la persona, por ejemplo Claude Code o Claude de escritorio. Ahí vive el modelo.
- **Cliente**: el componente dentro del host que mantiene la conexión con un servidor. Un host abre un cliente por cada servidor configurado.
- **Servidor**: un programa que expone capacidades. El nuestro es `tienda-mcp` en `/mcp`.

Un servidor puede exponer tres tipos de capacidades: **tools** (funciones que el modelo decide llamar), **resources** (datos que el cliente puede leer) y **prompts** (plantillas que elige la persona). Este curso usa sobre todo tools.

Los mensajes son JSON-RPC 2.0: cada pedido lleva `jsonrpc`, `id`, `method` y `params`, y cada respuesta trae el mismo `id` con `result` o `error`. El detalle de qué viaja por HTTP está en la lección 1.4.

### Herramientas del asistente y tools MCP: el mismo concepto

Una herramienta del AI SDK y una tool MCP tienen la misma forma: un nombre, una descripción para el modelo y un schema de parámetros. En la rama `modulo-09` las dos puertas comparten el objeto `DEFINICIONES` de `productos.herramientas.ts`: `productos.mcp.ts` lo importa y usa la misma descripción y el mismo schema. Así el modelo de Claude y el de tu asistente ven exactamente la misma herramienta.

### Por qué una sola capa de LLM

Concentrar el proveedor en `src/llm/` da tres beneficios concretos:

1. **Cambiar de proveedor es tocar el `.env`**. `LlmModule` crea el modelo según `AI_PROVIDER` (módulo 2) y el resto de la app recibe `LlmService`.
2. **Tests sin red**: con `mock` el mismo `LlmService` funciona con un modelo falso.
3. **Un solo punto para medir y limitar**: el gasto (módulo 6) y las trazas (módulo 8) se registran donde se llama al modelo. Si cada service llamara al proveedor por su cuenta, tendrías que repetir eso en todos.

La alternativa, llamar al SDK del proveedor directo desde cada service, funciona en una demo. El costo aparece después: cambiar de proveedor obliga a tocar todo, y los tests necesitan API key.

### ¿Por qué el asistente no usa nuestro propio servidor MCP?

Podría: el AI SDK tiene un cliente MCP (`createMCPClient`, en el paquete `@ai-sdk/mcp`, que este proyecto no instala). Pero el asistente vive en el mismo proceso que los services. Pasar por `/mcp` agregaría una vuelta por HTTP, serialización a texto y otro punto de falla, sin ganar nada. MCP sirve para cruzar la frontera hacia un cliente que no controlas. Dentro de tu app, una llamada a un método es más simple.

### Errores típicos de diseño

- **Lógica en la puerta**: si el controlador filtra o calcula algo que la tool MCP no hace, las puertas se desincronizan. La regla va en el service.
- **Creer que MCP "trae" un modelo**: agregar `/mcp` no le da IA a tu backend. Le da herramientas al modelo de otro.
- **Importar `@ai-sdk/anthropic` fuera de `src/llm/`**: es la señal de que la capa se está filtrando.

### Para leer más

- https://modelcontextprotocol.io/specification/2025-11-25/architecture/index
- https://ai-sdk.dev/docs/foundations/providers-and-models
