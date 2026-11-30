import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LanguageModel } from 'ai';
import type { Env } from '../config/env';
import { LLM_MODEL } from './llm.constants';
import { LlmService } from './llm.service';
import { crearModeloMock } from './modelo-mock';

// Elige el modelo según AI_PROVIDER. Cambiar de proveedor = cambiar el .env.
// La validación de env.ts ya garantiza que AI_MODEL y la API key existen.
export function crearModelo(config: ConfigService<Env, true>): LanguageModel {
  const proveedor = config.get('AI_PROVIDER', { infer: true });
  const modelo = config.get('AI_MODEL', { infer: true }) as string;

  switch (proveedor) {
    case 'anthropic':
      return createAnthropic({ apiKey: config.get('ANTHROPIC_API_KEY', { infer: true }) })(modelo);
    case 'openai':
      return createOpenAI({ apiKey: config.get('OPENAI_API_KEY', { infer: true }) })(modelo);
    case 'google':
      return createGoogleGenerativeAI({
        apiKey: config.get('GOOGLE_GENERATIVE_AI_API_KEY', { infer: true }),
      })(modelo);
    case 'mock':
      return crearModeloMock();
  }
}

@Global()
@Module({
  providers: [
    { provide: LLM_MODEL, inject: [ConfigService], useFactory: crearModelo },
    LlmService,
  ],
  exports: [LlmService],
})
export class LlmModule {}
