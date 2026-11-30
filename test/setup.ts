// Corre antes de cada archivo de test, antes de importar la app
// (ConfigModule lee el entorno al importarse).
process.env.DATABASE_URL =
  process.env.DATABASE_URL_TEST ?? 'postgres://postgres:postgres@localhost:5432/tienda_test';
process.env.STAFF_API_KEY = 'clave-del-equipo-para-tests';
process.env.AI_PROVIDER = 'mock';
process.env.EMBEDDINGS_PROVIDER = 'mock';
process.env.VECTORIZAR_AL_ARRANCAR = 'false'; // los tests vectorizan cuando lo necesitan
process.env.REDIS_URL = process.env.REDIS_URL_TEST ?? 'redis://localhost:6379/1'; // db 1: no toca la de desarrollo
process.env.PRESUPUESTO_TOKENS_DIARIO = '1000000';
