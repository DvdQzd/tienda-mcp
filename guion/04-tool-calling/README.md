# Módulo 4 · Tool calling

Al terminar, el asistente consulta el catálogo y el stock por su cuenta, corrige sus propios errores, se detiene a tiempo, y solo el equipo de la tienda puede pedirle que modifique el stock. Código final: rama `modulo-04`, con 34 tests pasando. Duración total: unos 76 minutos.

**Diagrama:** loop de tool calling · máximo 5 vueltas.

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant A as Tu código<br/>AsistenteController + LlmService
    participant M as Modelo
    participant H as Herramientas<br/>ProductosService
    C->>A: POST /asistente/chat con la pregunta
    Note over A: Tu código decide qué herramientas existen<br/>(sin x-staff-key no hay ajustar_stock)
    loop hasta que responda, máximo 5 pasos (stopWhen)
        A->>M: instrucciones, pregunta, herramientas y resultados anteriores
        alt el modelo pide una herramienta
            M-->>A: quiero consultar_stock con este SKU
            A->>H: execute() lo corre tu código
            H-->>A: resultado o error
            Note over A,M: el resultado vuelve al modelo en el paso siguiente
        else el modelo responde
            M-->>A: texto final
        end
    end
    A-->>C: respuesta, completa, pasos y uso
```

El modelo solo decide qué herramienta pedir; quien la ejecuta, y quien decide cuáles existen, es tu código. Si al quinto paso el modelo todavía pide herramientas, el loop se corta y la respuesta sale con `completa: false` (también si el texto quedó truncado).

| Lección | Duración | Objetivo |
| --- | --- | --- |
| [4.1 Cómo funciona tool calling](01-como-funciona-tool-calling.md) | 8 min | Entender que el modelo pide y tu código ejecuta |
| [4.2 Una herramienta es un service con descripción](02-una-herramienta-es-un-service-con-descripcion.md) | 10 min | Definir las herramientas una vez y usarlas en el asistente y en MCP |
| [4.3 El loop](03-el-loop.md) | 10 min | `conversar()` con `stopWhen` y los pasos que dio el modelo |
| [4.4 El asistente que sí sabe](04-el-asistente-que-si-sabe.md) | 12 min | `/asistente/chat` respondiendo con datos reales; búsqueda con plurales y tallas |
| [4.5 Cuando una herramienta falla](05-cuando-una-herramienta-falla.md) | 8 min | Devolver el error al modelo para que corrija |
| [4.6 Límites](06-limites.md) | 8 min | Cortar a tiempo y responder bien si se acaban los pasos |
| [4.7 Permisos](07-permisos.md) | 12 min | Que solo el equipo pueda usar la herramienta que escribe |
| [4.8 Tests de tool calling](08-tests-de-tool-calling.md) | 8 min | Simular llamadas a herramientas, errores y loops |

**Qué necesita cada demo:** 4.1 necesita un proveedor real para el gancho del inicio (con `mock` solo se ve un eco); 4.4 parte con `mock` y termina con un proveedor real; 4.5 y 4.7 necesitan un proveedor real (el mock siempre llama a la primera herramienta); 4.6 se graba mejor con `mock`; 4.8 no necesita `.env`. No hace falta Docker en este módulo: los productos siguen en memoria hasta el módulo 5a.
