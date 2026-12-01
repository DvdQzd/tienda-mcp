# 3.4 El modelo decide, el código ejecuta

> Módulo 3 · Salida estructurada · 8 min · código: rama `modulo-03`

- **En pantalla:** `/asistente/buscar` y `ProductosService.filtrar()`. Demo con el modelo real: «¿tienen algo plomo?» termina en `color: "gris"`. Después, la misma frase con el mock, que no la entiende: así se ve qué aporta el modelo.
- **Decir sí o sí:** la respuesta incluye los `filtros` que entendió el modelo, para depurar y para que el frontend pueda mostrar «buscando: polerón gris, talla L». El precio y el stock se filtran con código, nunca "a ojo" del modelo.
