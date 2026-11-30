import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { AISDKError, APICallError, RetryError } from 'ai';
import type { Response } from 'express';

// Traduce los errores del proveedor de IA a respuestas HTTP claras,
// en vez del "Internal server error" genérico.
@Catch(AISDKError)
export class LlmErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(LlmErrorFilter.name);

  catch(error: AISDKError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    // Tras agotar los reintentos, el AI SDK envuelve el último error en un RetryError.
    const causa = RetryError.isInstance(error) ? error.lastError : error;
    const status = APICallError.isInstance(causa) ? causa.statusCode : undefined;

    this.logger.error(`Proveedor de IA: ${error.message}`);

    if (res.headersSent) return res.end(); // el streaming ya había empezado

    if (status === 401 || status === 403) {
      return res.status(HttpStatus.BAD_GATEWAY).json({
        statusCode: HttpStatus.BAD_GATEWAY,
        message: 'El proveedor de IA rechazó la API key. Revisa tu .env.',
      });
    }
    if (status === 429) {
      return res.status(HttpStatus.TOO_MANY_REQUESTS).json({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        message: 'El proveedor de IA está limitando las solicitudes. Intenta en unos segundos.',
      });
    }
    return res.status(HttpStatus.BAD_GATEWAY).json({
      statusCode: HttpStatus.BAD_GATEWAY,
      message: 'El proveedor de IA no respondió correctamente.',
    });
  }
}
