# 3.2 Output.object con Zod

> Módulo 3 · Salida estructurada · 10 min · código: rama `modulo-03`

- **En pantalla:** `LlmService.extraer()` con `generateText({ output: Output.object({ schema }) })` y `resultado.output` ya tipado.
- **Decir sí o sí:** el AI SDK convierte el schema de Zod en JSON Schema y se lo manda al proveedor. Cada `.describe()` llega al modelo como instrucción: "35 lucas = 35000" es una línea de documentación que también es un prompt.

```typescript
const resultado = await generateText({
  model: this.modelo,
  instructions,
  messages,
  output: Output.object({ schema }),
});
return resultado.output; // ya validado contra el schema
```
