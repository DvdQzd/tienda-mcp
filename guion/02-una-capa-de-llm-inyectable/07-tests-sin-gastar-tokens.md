# 2.7 Tests sin gastar tokens

> Módulo 2 · Una capa de LLM inyectable · 10 min · código: rama `modulo-02`

- **En pantalla:** npm install -D vitest unplugin-swc @swc/core @nestjs/testing supertest, `vitest.config.mts` con SWC, `test/asistente.spec.ts` y `npm test` con los 11 tests en verde.
- **Decir sí o sí:** se levanta la app completa y se reemplaza solo `LLM_MODEL` con `overrideProvider`. SWC es necesario porque Nest depende de la metadata de los decoradores.
