# 5a.3 Ajustes de stock sin carreras

> Módulo 5a · Postgres, pgvector y RAG sobre documentos · 8 min · código: rama `modulo-05a`

- **En pantalla:** primero la versión ingenua (leer, sumar, guardar) y cómo dos ajustes al mismo tiempo se pisan. Después el `UPDATE ... SET stock = stock + :cantidad WHERE stock + :cantidad >= 0` con `RETURNING`, y el test con tres restas simultáneas donde solo una pasa.
- **Decir sí o sí:** con un agente que escribe, esto ya no es teoría: dos personas del equipo pueden pedirle ajustes a la vez. El `CHECK (stock >= 0)` de la tabla es la última red de seguridad, aunque el código tenga un bug.
