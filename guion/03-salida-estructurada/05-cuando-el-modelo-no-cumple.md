# 3.5 Cuando el modelo no cumple

> Módulo 3 · Salida estructurada · 12 min · código: rama `modulo-03`

- **En pantalla:** un modelo que responde `{"talla":"XXL"}` y uno que responde texto suelto. El AI SDK lanza `NoObjectGeneratedError`, con la causa (`TypeValidationError` o `JSONParseError`) y lo que respondió el modelo en `.text`.
- **Decir sí o sí:** la estrategia tiene tres pasos. Primero, devolverle su respuesta con el error y pedirle que corrija una vez. Si sigue sin cumplir, lanzar `ExtraccionFallidaError`. Y en el controlador, responder 200 con `entendido: false` y una sugerencia. Ojo: un error de API key o de red no se corrige pidiéndole otra cosa al modelo; esos van directo al filtro del módulo 2.
