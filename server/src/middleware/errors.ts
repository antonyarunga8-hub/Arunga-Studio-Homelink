import type { ErrorRequestHandler, RequestHandler } from 'express';
import { HttpError } from '../lib/errors';
import { logger } from '../infrastructure/logger';

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'not_found', message: 'Route not found', requestId: String(req.id) } });
};

const DATABASE_UNAVAILABLE = new Set([
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoServerSelectionError',
  'MongooseServerSelectionError',
  'MongoNotConnectedError',
  'MongoPoolClearedError',
]);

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
  // Malformed percent-encoding in the path.
  if (err instanceof URIError) {
    res.status(400).json({ error: { code: 'bad_request', message: 'Malformed URL', requestId } });
    return;
  }
  const { code, name, message } = (err ?? {}) as { code?: unknown; name?: string; message?: string };
  // Two identical requests raced past an existence check; the unique index decided.
  if (code === 11000) {
    res.status(409).json({ error: { code: 'conflict', message: 'This already exists', requestId } });
    return;
  }
  if (DATABASE_UNAVAILABLE.has(name ?? '') || /buffering timed out/.test(message ?? '')) {
    logger.error({ err, requestId }, 'database unavailable');
    res.status(503).json({ error: { code: 'unavailable', message: 'Home Link is temporarily unavailable. Try again shortly.', requestId } });
    return;
  }
  logger.error({ err, requestId }, 'unhandled error');
  res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong', requestId } });
};
