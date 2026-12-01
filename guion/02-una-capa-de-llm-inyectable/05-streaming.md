# 2.5 Streaming

> Módulo 2 · Una capa de LLM inyectable · 12 min · código: rama `modulo-02`

- **En pantalla:** `curl -N` mostrando cómo llega el texto por partes, y el loop sobre `resultado.stream`.
- **Decir sí o sí:** el `AbortController` atado a `res.on('close')` corta la llamada al proveedor si el usuario cierra la pestaña, y así se deja de pagar por tokens que nadie va a leer.

```typescript
for await (const parte of resultado.stream) {
  if (parte.type === 'error') throw parte.error;
  if (parte.type === 'text-delta') {
    if (!res.headersSent) res.status(200).type('text/plain; charset=utf-8');
    res.write(parte.text);
  }
}
res.end();
```
