# 4.5 Cuando una herramienta falla

> Módulo 4 · Tool calling · 8 min · código: rama `modulo-04`

- **En pantalla:** el modelo pide `consultar_stock` con un SKU mal escrito; el service lanza `NotFoundException`; el AI SDK le devuelve el error como resultado fallido, y en la siguiente vuelta el modelo corrige el SKU.
- **Decir sí o sí:** no hace falta capturar el error en cada herramienta: el AI SDK lo convierte en un resultado que el modelo puede leer. Por eso los mensajes de error de tus services tienen que ser claros: ahora los lee una IA.
