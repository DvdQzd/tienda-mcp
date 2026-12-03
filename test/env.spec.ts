import { describe, expect, it } from 'vitest';
import { validarEnv } from '../src/config/env';

describe('validarEnv', () => {
  it('sin variables usa el modelo mock y el puerto 3000', () => {
    expect(validarEnv({})).toMatchObject({ AI_PROVIDER: 'mock', PORT: 3000 });
  });

  it('con un proveedor real exige el modelo y su API key', () => {
    expect(() => validarEnv({ AI_PROVIDER: 'anthropic' })).toThrow(
      /AI_MODEL[\s\S]*ANTHROPIC_API_KEY/,
    );
  });

  it('acepta un proveedor real bien configurado', () => {
    const env = validarEnv({
      AI_PROVIDER: 'openai',
      AI_MODEL: 'un-modelo',
      OPENAI_API_KEY: 'sk-test',
    });
    expect(env.AI_PROVIDER).toBe('openai');
  });

  it('trata las variables vacías del .env como faltantes', () => {
    expect(() =>
      validarEnv({ AI_PROVIDER: 'google', AI_MODEL: '', GOOGLE_GENERATIVE_AI_API_KEY: '' }),
    ).toThrow(/AI_MODEL/);
    // La clave queda en el resultado, con undefined: si faltara, ConfigService.get() iría a
    // buscarla a process.env y se encontraría con el "" del .env.
    const env = validarEnv({ AI_MODEL: '' });
    expect(Object.hasOwn(env, 'AI_MODEL')).toBe(true);
    expect(env.AI_MODEL).toBeUndefined();
  });

  it('rechaza una STAFF_API_KEY demasiado corta', () => {
    expect(() => validarEnv({ STAFF_API_KEY: 'corta' })).toThrow(/16 caracteres/);
  });
});
