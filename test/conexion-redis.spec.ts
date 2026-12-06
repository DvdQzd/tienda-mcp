import { describe, expect, it } from 'vitest';
import { conexionRedis } from '../src/colas/colas.module';

describe('conexionRedis', () => {
  it('decodifica el usuario y la clave de REDIS_URL', () => {
    // En una URL, @ se escribe %40 y % se escribe %25.
    const conexion = conexionRedis('redis://mi%40usuario:p%40ss%25word@redis.ejemplo.cl:6380');
    expect(conexion).toMatchObject({
      host: 'redis.ejemplo.cl',
      port: 6380,
      username: 'mi@usuario',
      password: 'p@ss%word',
    });
  });

  it('con rediss:// activa TLS y lee el número de db', () => {
    expect(conexionRedis('rediss://default:clave@redis.ejemplo.cl:6379/4')).toMatchObject({
      username: 'default',
      password: 'clave',
      db: 4,
      tls: {},
    });
    const local = conexionRedis('redis://localhost:6379');
    expect(local).toMatchObject({ db: 0, tls: undefined, username: undefined, password: undefined });
  });
});
