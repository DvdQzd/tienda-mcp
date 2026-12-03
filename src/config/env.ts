import { z } from 'zod';

// Variables de entorno del proyecto, validadas al arrancar.
// Si falta algo, la app no levanta y el error dice exactamente qué falta.
const API_KEY_POR_PROVEEDOR = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
} as const;

// "VARIABLE=" vacía en el .env cuenta como no definida.
const opcional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

export const DATABASE_URL_DEV = 'postgres://postgres:postgres@localhost:5432/tienda';

export const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    // URL pública de la app (módulo 7): con ella se arman el recurso MCP y el callback de OAuth.
    PUBLIC_URL: z.string().url().default('http://localhost:3000'),
    DATABASE_URL: z.string().url().default(DATABASE_URL_DEV),
    // Redis para las colas (módulo 6).
    REDIS_URL: z.string().url().default('redis://localhost:6379'),
    // Tope de tokens (entrada + salida) por día. Vacío = sin tope.
    PRESUPUESTO_TOKENS_DIARIO: opcional(z.coerce.number().int().positive()),
    // mock = modelo de prueba local: el proyecto funciona sin API key.
    AI_PROVIDER: z.enum(['mock', 'anthropic', 'openai', 'google']).default('mock'),
    // El id del modelo según tu proveedor, por ejemplo claude-haiku-5-5.
    AI_MODEL: z.string().optional(),
    // Embeddings (módulo 5). Anthropic no ofrece embeddings: se usa otro proveedor.
    EMBEDDINGS_PROVIDER: z.enum(['mock', 'openai', 'google']).default('mock'),
    EMBEDDINGS_MODEL: z.string().optional(),
    // Al arrancar, vectoriza en segundo plano los productos pendientes (módulo 5b).
    // Con millones de filas, mejor false y correr npm run vectorizar.
    VECTORIZAR_AL_ARRANCAR: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    ANTHROPIC_API_KEY: z.string().optional(),
    OPENAI_API_KEY: z.string().optional(),
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
    // OAuth para MCP (módulo 7). Sin GITHUB_CLIENT_ID, MCP queda sin autenticación (solo desarrollo).
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    JWT_SECRET: z.string().optional(),
    // Usuarios de GitHub del equipo (separados por coma): reciben el rol "equipo" en MCP.
    EQUIPO_GITHUB: z.string().default(''),
    // Dónde guarda OAuth los clientes registrados y los perfiles: memoria (se pierden al reiniciar) o postgres.
    OAUTH_STORE: z.enum(['memoria', 'postgres']).default('memoria'),
    // Precio de AI_MODEL en dólares por millón de tokens (módulo 8), copiado de la página de
    // precios de tu proveedor. Sin precio, las trazas guardan tokens pero no costo.
    PRECIO_ENTRADA_USD_MILLON: opcional(z.coerce.number().nonnegative()),
    PRECIO_SALIDA_USD_MILLON: opcional(z.coerce.number().nonnegative()),
    // Preguntas al asistente por minuto y por IP (módulo 8): frena abusos que te cuestan plata.
    LIMITE_ASISTENTE_POR_MINUTO: z.coerce.number().int().positive().default(20),
    // Cuántos proxies hay delante de la app (para leer la IP real de X-Forwarded-For).
    // 1 en las plataformas de deploy. 0 si la app queda expuesta directo a internet: si no,
    // cualquiera podría inventar su IP en ese header y saltarse el límite por IP.
    TRUST_PROXY: z.coerce.number().int().min(0).default(1),
    // Sembrar el catálogo y los pedidos de demo al arrancar. false en una tienda real.
    SEMBRAR_DATOS_DEMO: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    // Clave del equipo de la tienda (header x-staff-key): habilita las herramientas que escriben
    // en la API y el chat, y las rutas del equipo. Vacía = nadie puede escribir. MCP usa OAuth (módulo 7).
    STAFF_API_KEY: z
      .string()
      .optional()
      .refine((v) => !v || v.length >= 16, 'STAFF_API_KEY debe tener al menos 16 caracteres'),
  })
  .superRefine((env, ctx) => {
    if (env.AI_PROVIDER === 'mock') return;
    if (!env.AI_MODEL) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_MODEL'],
        message: `Con AI_PROVIDER=${env.AI_PROVIDER} tienes que definir AI_MODEL`,
      });
    }
    const clave = API_KEY_POR_PROVEEDOR[env.AI_PROVIDER];
    if (!env[clave]) {
      ctx.addIssue({
        code: 'custom',
        path: [clave],
        message: `Con AI_PROVIDER=${env.AI_PROVIDER} tienes que definir ${clave}`,
      });
    }
  })
  .superRefine((env, ctx) => {
    if (!env.GITHUB_CLIENT_ID) return;
    if (!env.GITHUB_CLIENT_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['GITHUB_CLIENT_SECRET'], message: 'Con GITHUB_CLIENT_ID tienes que definir GITHUB_CLIENT_SECRET' });
    }
    if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Con OAuth activo, JWT_SECRET debe tener al menos 32 caracteres' });
    }
  })
  .superRefine((env, ctx) => {
    if (env.EMBEDDINGS_PROVIDER === 'mock') return;
    if (!env.EMBEDDINGS_MODEL) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMBEDDINGS_MODEL'],
        message: `Con EMBEDDINGS_PROVIDER=${env.EMBEDDINGS_PROVIDER} tienes que definir EMBEDDINGS_MODEL`,
      });
    }
    const clave = API_KEY_POR_PROVEEDOR[env.EMBEDDINGS_PROVIDER];
    if (!env[clave]) {
      ctx.addIssue({
        code: 'custom',
        path: [clave],
        message: `Con EMBEDDINGS_PROVIDER=${env.EMBEDDINGS_PROVIDER} tienes que definir ${clave}`,
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

// ConfigModule llama a esta función con process.env (y lo que venga del .env).
export function validarEnv(config: Record<string, unknown>): Env {
  // "VARIABLE=" vacía en el .env = no definida: así se usa el valor por defecto.
  const sinVacias = Object.fromEntries(Object.entries(config).filter(([, v]) => v !== ''));
  const resultado = envSchema.safeParse(sinVacias);
  if (!resultado.success) {
    const detalle = resultado.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Configuración inválida:\n${detalle}`);
  }
  // Todas las claves del schema, aunque queden undefined. ConfigService.get() solo busca en
  // process.env las que faltan, y ahí una "VARIABLE=" vacía seguiría valiendo "".
  const todas = Object.fromEntries(Object.keys(envSchema.shape).map((clave) => [clave, undefined]));
  return { ...todas, ...resultado.data } as Env;
}
