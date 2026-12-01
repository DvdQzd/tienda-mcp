# 4.3 El loop

> Módulo 4 · Tool calling · 10 min · código: rama `modulo-04`

**Objetivo:** escribir `LlmService.conversar()`, que deja al modelo llamar herramientas hasta responder, con un tope de pasos.

## Antes de grabar
- Estado de partida: lo que quedó en 4.2.
- `.env` con `mock` basta (todavía no hay endpoint).
- Abierto: `src/llm/llm.service.ts`.

## En pantalla
1. Agregar a los imports de `'ai'`: `stepCountIs` y `type ToolSet`.
2. Las interfaces nuevas:
   ```ts
   export interface Conversacion {
     instrucciones?: string;
     pregunta: string;
     herramientas: ToolSet;
     maxPasos?: number; // límite de vueltas modelo → herramienta → modelo
   }
   export interface PasoHerramienta { herramienta: string; entrada: unknown; ok: boolean; }
   export interface RespuestaConHerramientas extends Respuesta { pasos: PasoHerramienta[]; }
   ```
   (El campo `completa` se agrega en 4.6.)
3. El método `conversar()`: el mismo `generateText` de `generar()`, más `tools: herramientas` y `stopWhen: stepCountIs(maxPasos)` (`maxPasos = 5` por defecto), con `timeout: 60_000` porque ahora son varias llamadas.
4. Armar los `pasos` recorriendo `resultado.steps`: de cada `paso.content` se toman las partes `tool-result` (ok) y `tool-error` (falló), con `toolName` e `input`. Una línea de log por herramienta: `tool consultar_stock ok`.
5. Devolver `texto: resultado.text`, `pasos` y `uso: resumirUso(resultado.totalUsage)`.
6. `npx tsc --noEmit` sin errores.

## Decir sí o sí
- `generateText` hace el loop por ti: si el modelo pide una herramienta que tiene `execute`, el AI SDK la ejecuta, agrega el resultado a los mensajes y vuelve a llamar al modelo.
- `stopWhen` decide cuándo parar. Sin él, `generateText` se detiene después del primer paso: ejecuta la herramienta, pero el modelo nunca ve el resultado.
- El uso de tokens se toma de `totalUsage`, que suma todas las vueltas; `usage` sería solo la última.
- `pasos` es lo que el modelo hizo: qué herramienta, con qué entrada y si funcionó. Sirve para depurar y para mostrarlo al usuario.

## Cierre
- `npx tsc --noEmit` sin errores (el método existe, pero todavía nadie lo llama).
- "En la siguiente lección lo conectamos a un endpoint y le hacemos la pregunta que el asistente no podía contestar."
