import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { AISDKError, APICallError, RetryError, StreamProviderError } from 'ai';
import type { Response } from 'express';

export interface ErrorTraducido {
  statusCode: number;
  message: string;
}

const TIMEOUT: ErrorTraducido = {
  statusCode: HttpStatus.GATEWAY_TIMEOUT,
  message: 'El proveedor de IA tardó demasiado en responder. Intenta de nuevo.',
};

// Traduce los errores del proveedor de IA a respuestas HTTP claras,
// en vez del "Internal server error" genérico.
// DOMException: así llega el timeout de generateText (TimeoutError), que no es un AISDKError.
@Catch(AISDKError, DOMException)
export class LlmErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(LlmErrorFilter.name);

  catch(error: AISDKError | DOMException, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    this.logger.error(`Proveedor de IA: ${error.name} ${error.message}`);
    return responderError(res, traducirError(error));
  }
}

// Una sola traducción para la respuesta completa y para el streaming.
export function traducirError(error: unknown): ErrorTraducido {
  // Tras agotar los reintentos, el AI SDK envuelve el último error en un RetryError.
  const causa = RetryError.isInstance(error) ? error.lastError : error;
  if (causa instanceof DOMException && causa.name === 'TimeoutError') return TIMEOUT;
  // A mitad del stream, el error del proveedor puede llegar como StreamProviderError: también trae statusCode.
  const status =
    APICallError.isInstance(causa) || StreamProviderError.isInstance(causa) ? causa.statusCode : undefined;

  if (status === 401 || status === 403) {
    return {
      statusCode: HttpStatus.BAD_GATEWAY,
      message: 'El proveedor de IA rechazó la API key. Revisa tu .env.',
    };
  }
  if (status === 400 || status === 404) {
    return {
      statusCode: HttpStatus.BAD_GATEWAY,
      message: 'El proveedor de IA rechazó la petición. Revisa AI_MODEL en tu .env (¿el id del modelo está bien escrito?).',
    };
  }
  if (status === 429) {
    return {
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      message: 'El proveedor de IA está limitando las solicitudes. Intenta en unos segundos.',
    };
  }
  if (status === 504) return TIMEOUT; // el proveedor no alcanzó a responder a tiempo
  return {
    statusCode: HttpStatus.BAD_GATEWAY,
    message: 'El proveedor de IA no respondió correctamente.',
  };
}

// Si el streaming ya empezó, el 200 ya salió: el error va como último fragmento del texto.
export function responderError(res: Response, error: ErrorTraducido) {
  if (res.headersSent) return res.end(`\n[error ${error.statusCode}] ${error.message}\n`);
  return res.status(error.statusCode).json(error);
}

export function responderTimeout(res: Response) {
  return responderError(res, TIMEOUT);
}
