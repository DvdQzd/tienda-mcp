import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { AISDKError, APICallError, RetryError } from 'ai';
import type { Response } from 'express';

// Traduce los errores del proveedor de IA a respuestas HTTP claras,
// en vez del "Internal server error" genérico.
// DOMException: así llega el timeout de generateText (TimeoutError), que no es un AISDKError.
@Catch(AISDKError, DOMException)
export class LlmErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(LlmErrorFilter.name);

  catch(error: AISDKError | DOMException, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof DOMException) {
      this.logger.error(`Proveedor de IA: ${error.name} ${error.message}`);
      if (res.headersSent) return res.end();
      if (error.name === 'TimeoutError') return responderTimeout(res);
      return res.status(HttpStatus.BAD_GATEWAY).json({
        statusCode: HttpStatus.BAD_GATEWAY,
        message: 'El proveedor de IA no respondió correctamente.',
      });
    }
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
    if (status === 400 || status === 404) {
      return res.status(HttpStatus.BAD_GATEWAY).json({
        statusCode: HttpStatus.BAD_GATEWAY,
        message: 'El proveedor de IA rechazó la petición. Revisa AI_MODEL en tu .env (¿el id del modelo está bien escrito?).',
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

export function responderTimeout(res: Response) {
  return res.status(HttpStatus.GATEWAY_TIMEOUT).json({
    statusCode: HttpStatus.GATEWAY_TIMEOUT,
    message: 'El proveedor de IA tardó demasiado en responder. Intenta de nuevo.',
  });
}
