# 1 Qué es MCP y qué vamos a construir

> Video gratis · Tu API NestJS como servidor MCP · 6 min · código: rama `inicio`

**Objetivo:** ver la API de partida funcionando y entender MCP como una segunda puerta al mismo service.

## Antes de grabar
- Repo clonado y en la rama `inicio` (`git checkout inicio`), con `npm install` hecho.
- Node 22.22.3, 24.15 o superior: es el piso de NestJS 12.
- Puerto 3000 libre. Dos terminales: una para el servidor y otra para `curl`.
- Láminas listas: `portada`, `punto-partida`, `que-es-mcp` y `dos-puertas`.

## En pantalla
1. Lámina `portada`. Presentarse y decir qué vamos a lograr: tomar una API NestJS que ya existe y exponerla como servidor MCP, sin duplicar lógica.
2. Abrir `src/app.module.ts`: el controlador y el service se registran directo en `AppModule`.
3. Abrir `src/productos/productos.service.ts`: 7 productos en memoria y tres métodos, `buscar`, `porSku` y `stockBajo`. Mostrar que `buscar` exige que cada palabra aparezca en algún campo y que `normalizar` quita tildes, para que «poleron» encuentre «Polerón».
4. Levantar la API:
   ```bash
   npm run start:dev
   ```
   Esperado, al final del log:
   ```
   API REST: http://localhost:3000/productos
   ```
5. Segunda terminal:
   ```bash
   curl localhost:3000/productos/stock-bajo
   curl -G localhost:3000/productos --data-urlencode "q=polerón gris"
   ```
   El primero devuelve `POL-BLA-M` (stock 0), `PLN-GRI-L` (2) y `POL-NEG-M` (3), del más escaso al menos escaso. El segundo, `PLN-GRI-L` y `PLN-GRI-XL`. `--data-urlencode` se encarga de la tilde y el espacio.
6. Lámina `punto-partida`: «¿Y si un modelo pudiera usar estas mismas reglas?».
7. Lámina `que-es-mcp`. MCP en una frase: un protocolo estándar para que un modelo descubra y llame las herramientas de tu servidor. Por el cable viaja JSON-RPC: `tools/list` para descubrir y `tools/call` para ejecutar.
8. Lámina `dos-puertas`: el controlador REST y las tools MCP llaman al mismo `ProductosService`.

## Decir sí o sí
- En MCP **el modelo vive en el cliente** (Claude, Claude Code). Nuestro servidor no llama a ningún modelo: describe sus herramientas y las ejecuta cuando el cliente se lo pide. No hace falta API key.
- No vamos a reescribir nada del service. Solo abrimos una segunda puerta.
- Si mañana cambia una regla, por ejemplo cómo se busca, cambia para las dos puertas a la vez.

## Cierre
- La API responde a los dos `curl` como arriba.
- Puente: «Para abrir la puerta MCP necesitamos una librería y tres archivos. Partamos por instalarla».

## A fondo

### Qué es MCP

MCP (Model Context Protocol) define cómo un cliente que tiene un modelo se conecta a servidores que ofrecen capacidades. Un servidor puede ofrecer tres cosas: **tools** (acciones que el modelo decide llamar), **resources** (datos que el cliente puede leer) y **prompts** (plantillas). En este video solo usamos tools.

Los mensajes son JSON-RPC 2.0: cada pedido tiene `jsonrpc`, `id`, `method` y `params`, y cada respuesta trae `result` o `error`. Los métodos que importan aquí:

- `initialize`: el cliente se presenta y el servidor responde sus capacidades.
- `tools/list`: el servidor devuelve cada tool con `name`, `description` e `inputSchema` (un JSON Schema de los argumentos).
- `tools/call`: el cliente pide ejecutar una tool con un nombre y argumentos.

El modelo del cliente lee los nombres, las descripciones y los schemas para decidir qué llamar y con qué argumentos. Por eso la descripción de una tool es casi un prompt: si es vaga, el modelo elige mal.

### Por qué no basta la API REST

Un modelo podría llamar a la API REST si alguien le explicara cada endpoint. MCP resuelve eso con un formato común: cualquier cliente MCP descubre las tools de cualquier servidor MCP sin código a medida. Escribes el servidor una vez y lo usan Claude, Claude Code o cualquier otro cliente compatible.

### Por qué el service no cambia

`ProductosService` ya tiene la lógica: filtrar, normalizar tildes, ordenar por stock. Si las tools copiaran esa lógica, habría dos versiones que se desincronizan con el tiempo. La regla del video es que las tools solo traducen: reciben argumentos, llaman a un método del service y devuelven el resultado en el formato de MCP.

### Para leer más
- [Especificación de MCP: tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)
