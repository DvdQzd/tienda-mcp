import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

// Datos de "quién originó esto" que viajan con el request sin pasarlos de función en función.
// Con ellos, cada traza del modelo sabe a qué request (o tarea) pertenece.
export interface Contexto {
  requestId: string;
  origen: string; // "POST /asistente/chat", "tarea", "evals"...
}

const almacen = new AsyncLocalStorage<Contexto>();

export const contexto = {
  actual: (): Contexto | undefined => almacen.getStore(),
  // Para trabajo que no nace de un request HTTP: workers de BullMQ, scripts.
  ejecutar: <T>(datos: Contexto, fn: () => T): T => almacen.run(datos, fn),
};

const ID_VALIDO = /^[\w-]{8,64}$/;

// Primer middleware de la app. Si el cliente (o el proxy) ya trae un x-request-id, se respeta:
// así un mismo id une los logs del proxy, de la app y las trazas.
export function middlewareContexto(req: Request, res: Response, next: NextFunction) {
  const recibido = req.header('x-request-id');
  const requestId = recibido && ID_VALIDO.test(recibido) ? recibido : randomUUID();
  res.setHeader('x-request-id', requestId);
  almacen.run({ requestId, origen: `${req.method} ${req.path}` }, next);
}
