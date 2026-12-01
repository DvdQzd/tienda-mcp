# 4.7 Permisos

> Módulo 4 · Tool calling · 12 min · código: rama `modulo-04`

- **En pantalla:** `ajustar_stock`, que solo aparece con el header `x-staff-key` igual a `STAFF_API_KEY`. Demo: con la clave, "llegaron 10 poleras negras M" ajusta el stock; sin la clave, el modelo no tiene esa herramienta; y una resta imposible falla dentro del service sin tocar el stock.
- **Decir sí o sí:** los permisos se aplican antes de que el modelo vea las herramientas, nunca con una instrucción tipo "no uses ajustar\_stock": un prompt se puede saltar, una herramienta que no está no. El service valida igual (por ejemplo, que el stock no quede negativo), porque es la última línea de defensa. La clave compartida se queda para la API interna; en el módulo 7, MCP pasa a usuarios reales con OAuth, y recién ahí la escritura llega a MCP.
