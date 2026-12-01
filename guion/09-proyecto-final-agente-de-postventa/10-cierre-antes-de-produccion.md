# 9.10 Cierre: antes de producción

> Módulo 9 · Proyecto final: agente de postventa · 6 min · código: rama `modulo-09`

**Objetivo:** cerrar el proyecto con la suite completa en verde, una lista de verificación para producción y el patrón que se lleva a otros dominios.

## Antes de grabar
- Estado de partida: el código como quedó al final de la 9.9 (igual a la rama `modulo-09`), con `docker compose up -d`.
- Abiertos: el `README.md` del repo (sección «Proyecto final: agente de postventa») y el diagrama del README de este módulo.

## En pantalla
1. La sección «Proyecto final: agente de postventa» del `README.md`: los tres endpoints, las herramientas MCP y el `curl` de ejemplo. Si la vas escribiendo en el video, que quede igual a la de `modulo-09`.
2. La suite completa:
   ```bash
   npm test
   ```
   Resultado: 128 tests en verde (107 de los módulos anteriores y 21 de `test/postventa.spec.ts`).
3. La lista de verificación, punto por punto:
   - Variables de entorno completas y precios del modelo configurados (`PRECIO_ENTRADA_USD_MILLON`, `PRECIO_SALIDA_USD_MILLON`). `TRUST_PROXY` según haya o no un proxy delante.
   - OAuth con `OAUTH_STORE=postgres` y `EQUIPO_GITHUB` con las personas correctas.
   - `PRESUPUESTO_TOKENS_DIARIO` y `LIMITE_ASISTENTE_POR_MINUTO` (también aplica a `/postventa/chat`).
   - Evals sobre el umbral con el modelo elegido (`npm run evals -- --umbral=0.8`).
   - Decidir cuánto tiempo se guardan las trazas y las conversaciones: hoy no se borran solas.
   - Un proveedor de correo real detrás de la bandeja de salida, guardando si cada correo se envió.
   - Que un aviso no se pierda si Redis falla justo después de aprobar (hoy se encola después de guardar).
   - `SEMBRAR_DATOS_DEMO=false` en producción: los productos y pedidos de demo (con números y correos que salen en este curso) no se cargan.
4. Volver al diagrama del módulo para cerrar.

## Decir sí o sí
- El mismo patrón sirve para cualquier dominio: herramientas pequeñas, verificación y reglas en el código, una persona donde hay riesgo, avisos con plantillas y medir siempre.
- El modelo conversa; el código y una persona deciden.
- Ese es el cierre del curso.

## Cierre
- `npm test` con 128 tests en verde: el código queda igual a la rama `modulo-09`.
- «Con esto tienes un backend con IA que puedes defender frente a tu equipo: qué hace el modelo, qué decide el código y cómo lo mides».
