# Módulo 4 · Tool calling

Al terminar, el asistente consulta el catálogo y el stock por su cuenta, corrige sus propios errores, se detiene a tiempo, y solo el equipo de la tienda puede pedirle que modifique el stock. Código final: rama `modulo-04`, con 31 tests pasando. Duración total: unos 70 minutos.

> **Diagrama:** loop de tool calling · máximo 5 vueltas. _(Pendiente: versión en Mermaid.)_

El modelo solo decide qué herramienta pedir; quien la ejecuta, y quien decide cuáles existen, es tu código.

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [4.1 Cómo funciona tool calling](01-como-funciona-tool-calling.md) | 8 min | Entender que el modelo pide y tu código ejecuta |
| [4.2 Una herramienta es un service con descripción](02-una-herramienta-es-un-service-con-descripcion.md) | 10 min | Definir las herramientas una vez y usarlas en el asistente y en MCP |
| [4.3 El loop](03-el-loop.md) | 10 min | `conversar()` con `stopWhen` y los pasos que dio el modelo |
| [4.4 El asistente que sí sabe](04-el-asistente-que-si-sabe.md) | 8 min | `/asistente/chat` respondiendo con datos reales |
| [4.5 Cuando una herramienta falla](05-cuando-una-herramienta-falla.md) | 8 min | Devolver el error al modelo para que corrija |
| [4.6 Límites](06-limites.md) | 8 min | Cortar a tiempo y responder bien si se acaban los pasos |
| [4.7 Permisos](07-permisos.md) | 12 min | Que solo el equipo pueda usar la herramienta que escribe |
| [4.8 Tests de tool calling](08-tests-de-tool-calling.md) | 8 min | Simular llamadas a herramientas, errores y loops |
