# 5a.7 Buscar por similitud

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 10 min · código: rama `modulo-05a`

- **En pantalla:** la consulta con `ORDER BY embedding <=> $1 LIMIT k` y `GET /documentos/buscar`. Demo con el mock: "¿puedo cambiar la talla de un producto en oferta?" encuentra la sección correcta (distancia 0,40), y "zapatillas" no devuelve nada. Después, "¿cuánto demora el despacho a Punta Arenas?": el mock no encuentra la sección de plazos porque no sabe que Punta Arenas está en Magallanes. Con un modelo real se muestra la diferencia.
- **Decir sí o sí:** `<=>` es distancia coseno: 0 es idéntico. El umbral (`DISTANCIA_MAXIMA`) depende del modelo de embeddings y se calibra con preguntas reales. Sin umbral, siempre vuelve "algo", aunque no tenga nada que ver.
