// Se importa primero en el script: evita que la app lance su propio backfill
// en segundo plano mientras el script hace el suyo.
process.env.VECTORIZAR_AL_ARRANCAR = 'false';
