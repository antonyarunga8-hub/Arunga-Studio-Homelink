import type { ErrorRequestHandler, RequestHandler } from 'express';
import { HttpError } from '../lib/errors';
import { logger } from '../infrastructure/logger';

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'not_found', message: 'Route not found', requestId: String(req.id) } });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const requestId = String(req.id);
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, requestId, details: err.details } });
    return;
  }
  // Body parser errors (malformed JSON, payload too large).
  if (typeof err === 'object' && err !== null && 'type' in err && 'status' in err) {
    const status = Number((err as { status: number }).status);
    if (status >= 400 && status < 500) {
      res.status(status).json({ error: { code: 'bad_request', message: 'Malformed or oversized request body', requestId } });
      return;
    }
  }
  logger.error({ err, requestId }, 'unhandled error');
  res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong', requestId } });
};
