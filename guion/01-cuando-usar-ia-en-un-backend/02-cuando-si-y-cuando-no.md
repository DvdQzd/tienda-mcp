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
