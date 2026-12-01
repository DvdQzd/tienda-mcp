# 6.7 La memoria cuesta

> Módulo 6 · Agentes en producción · 8 min · código: rama `modulo-06`

**Objetivo:** dejar de reenviar en cada pregunta los resultados de herramientas de turnos anteriores.

## Antes de grabar
- Estado de partida: el código como quedó en la 6.6.
- `docker compose up -d` y `npm run start:dev`.
- `.env` con `AI_PROVIDER=mock`, que aquí conviene: el mock llama a `buscar_productos` sin texto y trae el catálogo entero, así que la diferencia se nota mucho. Con un proveedor real también se ve, pero es menor.
- Abierto: `src/conversaciones/conversaciones.service.ts`.

## En pantalla
1. Sin compactar: en una conversación nueva, hacer dos preguntas ("¿Tienen polerones grises?" y "¿Y en talla L?") y anotar `uso.entrada` de la segunda respuesta.
2. En `conversaciones.service.ts`, agregar la constante `RESULTADO_OMITIDO` (`{ type: 'text', value: '(resultado de una consulta anterior, omitido para ahorrar tokens)' }`) y la función `compactar(mensaje)`: si el mensaje es `role: 'tool'`, cambia el `output` de cada parte `tool-result` por esa nota. El resto de los mensajes pasa igual.
3. En `historial()`, terminar con `.slice(inicio).map(compactar)`.
4. Repetir las dos preguntas en una conversación nueva: `uso.entrada` de la segunda baja.
5. Mostrar en `psql` que en la tabla `mensajes` sigue el resultado completo: se compacta al leer, no al guardar.
   ```bash
   docker compose exec db psql -U postgres tienda -c \
     "SELECT id, rol, length(contenido::text) FROM mensajes ORDER BY id"
   ```

## Decir sí o sí
- Cada pregunta paga de nuevo todo el historial que se envía. Un resultado grande de una herramienta se cobra en todas las preguntas que vienen después.
- La respuesta del asistente de ese turno ya resume lo importante, así que el resultado crudo de la herramienta sobra.
- Solo se compactan los turnos anteriores. Dentro del turno actual, el modelo ve los resultados completos.
- El precio: si el cliente pregunta por un detalle que estaba en el resultado pero no en la respuesta, el modelo tiene que volver a llamar a la herramienta.
- En la base queda todo; se compacta al leer. Para conversaciones largas, el siguiente paso es resumir el historial.

## Cierre
- `npm run build` compila y la segunda pregunta gasta menos tokens de entrada que antes. El test de la 6.9 revisa que viaje la nota y no el SKU del resultado anterior.
- "Ya sabemos cuánto gasta cada pregunta. En la siguiente le ponemos un tope al día."
