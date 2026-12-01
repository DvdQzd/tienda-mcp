# 1.3 La arquitectura del curso

> Módulo 1 · Cuándo usar IA en un backend · 8 min · código: rama `modulo-01`

- **En pantalla:** el diagrama de la sección anterior, construido por partes.
- **Decir sí o sí:** la lógica de negocio vive en los services y nadie la duplica. REST, las tools del agente y MCP son tres puertas a los mismos services. Solo `LlmService` habla con el proveedor de IA.
