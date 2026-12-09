# 4 Probarlo con el Inspector y Claude

> Video gratis · Tu API NestJS como servidor MCP · 8 min · código: rama `video-mcp`

**Objetivo:** ver el protocolo en el MCP Inspector, usar las tools desde Claude Code y cerrar con lo que falta para producción.

## Antes de grabar
- Servidor corriendo con `npm run start:dev` (código de la parte 3 o rama `video-mcp`).
- Para el Inspector: internet (se baja con `npx`) y un navegador. La versión probada es la 2.18.0; para grabar con esa misma, usa `npx @modelcontextprotocol/inspector@2.18.0` en vez de `npm run inspector`.
- Para Claude Code: instalado y con sesión iniciada. Antes de grabar, revisa con `claude mcp list` que no exista ya un servidor llamado `tienda`.
- Para Claude web (opcional): plan pago y `cloudflared` instalado.
- El link real del curso o de la lista de espera para la lámina `cierre`.
- Láminas listas: `probarlo`, `sin-login` y `cierre`.
- Ensaya los pasos 6 y 7 antes de grabar: Claude Code y Claude web no se probaron al escribir este guion. Lo probado es el servidor con `curl` y con el Inspector en modo línea de comandos.

## En pantalla
1. Lámina `probarlo`: tres formas de conectarse.
2. Segunda terminal:
   ```bash
   npm run inspector
   ```
   Abrir la URL que imprime la terminal (ya trae el token del Inspector). Elegir transporte *Streamable HTTP*, URL `http://localhost:3000/mcp` y conectar.
3. *List Tools*: aparecen `buscar_productos`, `consultar_stock` y `productos_stock_bajo`, cada una con su descripción y su schema.
4. `productos_stock_bajo` con `umbral` 5: `POL-BLA-M` (stock 0), `PLN-GRI-L` (2) y `POL-NEG-M` (3). Los mismos que entregó el `curl` de la parte 1.
5. `consultar_stock` con `sku` `NO-EXISTE`: el resultado viene con `isError: true` y el texto `No existe el SKU NO-EXISTE`.
6. Detener el Inspector. Conectar Claude Code:
   ```bash
   claude mcp add --transport http tienda http://localhost:3000/mcp
   ```
   Abrir Claude Code y preguntar: «¿Qué productos tienen poco stock?». Mostrar que llama a `productos_stock_bajo` y responde con los tres productos.
7. Opcional, Claude web como conector personalizado. Abrir un túnel temporal:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   Agregar `https://<subdominio>.trycloudflare.com/mcp` como conector personalizado en la configuración de conectores de Claude. Al terminar, cerrar el túnel con Ctrl+C.
8. Lámina `sin-login`.
9. Lámina `cierre`: lo que viene en el curso y el link.

## Decir sí o sí
- El Inspector muestra el protocolo sin un modelo de por medio: es lo primero que se prueba cuando una tool no se comporta como esperas.
- Claude Code se conecta en local, sin túnel. Claude web necesita una URL pública HTTPS.
- **Este servidor no tiene login.** Cualquiera con la URL puede llamar las tools. Úsalo solo con datos de prueba y cierra el túnel al terminar.
- Lo que falta para producción (login con GitHub, roles, tools que escriben y deploy) está en el curso.

## Cierre
- Las tres tools responden en el Inspector y Claude Code usa `productos_stock_bajo` para contestar.
- Al terminar de grabar: `claude mcp remove tienda`, para no dejar el servidor registrado.
- Cerrar con el llamado a la acción de la lámina `cierre`.

## A fondo

### Qué hace el Inspector

El MCP Inspector es una app web local del proyecto oficial de MCP. Hace de cliente: se conecta a tu servidor, manda `initialize`, lista las tools y te deja llamarlas a mano con un formulario armado desde el `inputSchema`. No usa ningún modelo, así que ves exactamente lo que responde tu servidor.

También tiene un modo de línea de comandos, útil para probar sin abrir el navegador:

```bash
npx @modelcontextprotocol/inspector@2.18.0 --cli http://localhost:3000/mcp --transport http --method tools/call --tool-name productos_stock_bajo
```

Responde el mismo `content` con los tres productos. Así se probó la versión 2.18.0 contra la rama `video-mcp`. La interfaz web de esa versión no se probó.

### Qué hace Claude Code con el servidor

`claude mcp add --transport http tienda http://localhost:3000/mcp` registra el servidor con el nombre `tienda`, por defecto solo para el proyecto actual. Al abrir una sesión, Claude Code pide `tools/list` y le pasa las tools al modelo. Cuando el modelo decide usar una, Claude Code hace el `tools/call` y le entrega el resultado. Antes de llamar una tool, Claude Code puede pedirte permiso.

Para revisar o borrar el registro:

```bash
claude mcp list
claude mcp remove tienda
```

Dentro de Claude Code, `/mcp` muestra el estado de la conexión.

### Por qué Claude web necesita un túnel

Claude web se conecta a los conectores desde los servidores de Anthropic, no desde tu computador. Por eso `localhost` no le sirve: necesita una URL pública con HTTPS. `cloudflared tunnel --url` crea una temporal sin configurar nada. Es solo para el demo: cualquiera que tenga esa URL puede llamar las tools mientras el túnel esté abierto.

### Lo que falta para producción

Este servidor es un buen punto de partida, pero le faltan cosas antes de exponerlo de verdad:

- **Login:** saber quién llama. En el módulo 7 del curso se agrega OAuth con GitHub, y la ruta `/mcp` pasa a un controlador de Nest para que un guard la proteja.
- **Roles:** que una tool de escritura, como ajustar stock, solo la pueda usar el equipo.
- **Deploy:** correrlo detrás de un proxy, con health check y Docker.
- **Datos reales:** los productos viven en memoria; en el curso pasan a Postgres.

### Para leer más
- [Claude Code: conectar servidores MCP](https://code.claude.com/docs/en/mcp)
- [Especificación de MCP: tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)
