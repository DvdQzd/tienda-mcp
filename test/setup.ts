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
// OAuth activo en los tests (módulo 7): credenciales falsas, nunca se llama a GitHub.
process.env.GITHUB_CLIENT_ID = 'github-client-de-prueba';
process.env.GITHUB_CLIENT_SECRET = 'github-secret-de-prueba';
process.env.JWT_SECRET = 'jwt-secret-de-prueba-con-mas-de-32-caracteres';
process.env.EQUIPO_GITHUB = 'persona-del-equipo';
process.env.OAUTH_STORE = 'memoria';
process.env.PUBLIC_URL = 'http://localhost:3000';
// Precio ficticio (módulo 8): 1 USD por millón de tokens de entrada y 5 de salida.
process.env.PRECIO_ENTRADA_USD_MILLON = '1';
process.env.PRECIO_SALIDA_USD_MILLON = '5';
process.env.LIMITE_ASISTENTE_POR_MINUTO = '20'; // el test del límite cuenta con 20, aunque tu .env diga otra cosa
