# 1.2 Cuándo sí y cuándo no

> Módulo 1 · Cuándo usar IA en un backend · 10 min · código: rama `modulo-01`

**Objetivo:** distinguir las tareas que piden un modelo de las que piden código normal, con ejemplos de la tienda.

## Antes de grabar
- Lección de pizarra: no se toca el código.
- Lámina o pizarra con una tabla vacía de dos columnas: «Modelo» y «Código normal».

## En pantalla
1. Llenar la columna **Modelo**, una fila a la vez:
   - Entender lenguaje ambiguo: «algo abrigado para el sur», «35 lucas».
   - Resumir reseñas de clientes.
   - Redactar la respuesta a un cliente.
   - Decidir qué herramienta usar para responder una pregunta.
2. Llenar la columna **Código normal**:
   - Calcular el total de un pedido.
   - Descontar stock.
   - Validar un RUT.
   - Aplicar un descuento.
3. Escribir debajo, en grande: **el modelo decide y redacta, el código ejecuta y garantiza.**
4. Un ejemplo que cruza las dos columnas: «Busco un polerón gris talla L por menos de 35 lucas».
   - El modelo lo convierte en filtros: `categoria: poleron`, `color: gris`, `talla: L`, `precioMaxClp: 35000` (módulo 3).
   - El código busca en el catálogo con esos filtros. El modelo no inventa productos ni precios.
5. Otro ejemplo: «llegaron 10 poleras negras M». El modelo propone ajustar el stock; el código lo ejecuta con validación y, desde el módulo 8, una persona del equipo lo aprueba antes.
6. Cerrar la tabla con tres costos del modelo: plata por llamada, segundos de espera y respuestas que pueden variar.

## Decir sí o sí
- Un modelo cuesta plata en cada llamada, tarda segundos y puede responder distinto cada vez. Además se puede equivocar.
- Código normal es todo lo que tiene **una sola respuesta correcta**: ahí no va un modelo.
- La regla del curso: **el modelo decide y redacta, el código ejecuta y garantiza.** Lo que el modelo devuelve se valida antes de usarlo.

## Cierre
- Sin código. Queda la tabla y la regla, que se repiten en el resto del curso.
- Puente: «Ahora veamos dónde vive cada cosa en la arquitectura del proyecto».

## A fondo

### Por qué un modelo no es una función

Un LLM (large language model) recibe texto y predice, token a token, qué texto sigue. Un token es un pedazo de palabra. En cada paso el modelo asigna probabilidades a los tokens posibles y elige uno. Por eso la misma pregunta puede dar dos respuestas distintas.

De ahí salen los tres costos de la tabla:

- **Plata**: los proveedores cobran por tokens de entrada (tu prompt, el historial, las definiciones de herramientas) y de salida (lo que el modelo escribe). En el AI SDK cada resultado trae `usage`, con `inputTokens` y `outputTokens`. En el módulo 6 eso alimenta el tope de gasto.
- **Tiempo**: generar cientos de tokens toma segundos. Un `SELECT` toma milisegundos. El streaming del módulo 2 no acorta el total, pero el usuario ve texto antes.
- **Variación y errores**: el AI SDK expone `temperature` y `topP` para controlar qué tan "creativo" es el muestreo. Bajarlos reduce la variación, pero no elimina los errores. Un modelo puede inventar con total seguridad un SKU que no existe. A eso se le llama alucinación.

### La regla en código: el modelo propone, el código dispone

La regla "el modelo decide y redacta, el código ejecuta y garantiza" se ve en el proyecto así:

1. **Entrada en lenguaje libre → estructura validada** (módulo 3). «Polerón gris talla L por menos de 35 lucas» se convierte en filtros con `Output.object` y un schema de Zod. Ese schema se arma con los valores reales del catálogo: `color` es un `z.enum` con los colores que existen. El `.describe()` le avisa al modelo que «plomo» es `gris`, y el enum no acepta ningún color fuera de la lista.
2. **El código busca**. `ProductosService` filtra con esos valores. El precio y el stock salen de los datos, no del modelo.
3. **Acciones con efecto → herramienta con validación y aprobación** (módulos 4 y 8). «Llegaron 10 poleras negras M» hace que el modelo proponga `ajustar_stock` con argumentos. Su schema exige una `cantidad` entera distinta de 0, entre -10.000 y 10.000, y un `motivo` para el registro; el service además busca el SKU. Solo quien es del equipo recibe esa herramienta: si no está en la lista, el modelo ni sabe que existe. Desde el módulo 8, la herramienta queda marcada con `user-approval` y una persona del equipo la aprueba antes de ejecutarla.

El modelo nunca toca la base directamente. Solo puede pedir lo que las herramientas permiten, y cada pedido pasa por un schema.

### Cómo decidir en un caso nuevo

Hazte cuatro preguntas:

1. **¿Hay una sola respuesta correcta?** Si sí, código normal. Validar un RUT es un buen ejemplo: el dígito verificador se calcula con el algoritmo de módulo 11 y siempre da lo mismo.
2. **¿La entrada es lenguaje humano ambiguo?** «Algo abrigado para el sur» no tiene una traducción exacta a SQL. Ahí el modelo aporta.
3. **¿Qué pasa si se equivoca?** Si el error es barato (un resumen de reseñas algo impreciso), basta con validar el formato. Si es caro (descontar stock), pon una herramienta con validación y, si corresponde, una aprobación humana.
4. **¿Cuánto cuesta a tu volumen?** Una llamada de un par de segundos está bien en un chat. En un endpoint que se llama mil veces por minuto, probablemente no.

### Errores típicos de diseño

- **Pedirle al modelo que calcule**: «suma estos tres precios» puede salir bien muchas veces y mal una. El total lo calcula el código.
- **Confiar en el JSON del modelo sin validar**: un campo que falta o un número como texto revienta más abajo, lejos de la causa. Valida con Zod justo donde entra.
- **Mandarle datos que no necesita**: cada token de contexto cuesta y alarga la respuesta. Las herramientas permiten que el modelo pida solo lo que le sirve.
- **Usar un modelo donde basta un filtro**: si el usuario elige de un menú, ya tienes la estructura. No hace falta un LLM para leerla.

### Para leer más

- https://ai-sdk.dev/docs/foundations/overview
- https://modelcontextprotocol.io/specification/2025-11-25/server/tools
