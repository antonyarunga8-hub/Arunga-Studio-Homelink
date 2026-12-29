import { randomUUID } from 'node:crypto';
import express, { type Request } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import type { Env } from './config/env';
import { clientKey } from './infrastructure/client-key';
import { logger } from './infrastructure/logger';
import { configureMailer } from './infrastructure/mailer';
import { inc } from './infrastructure/metrics';
import { authenticate } from './middleware/authenticate';
import { accountRoutes } from './modules/account/account.routes';
import { adminRoutes } from './modules/admin/admin.routes';
import { configureAiProvider } from './modules/ai/provider';
import { commandRoutes } from './modules/commands/commands.routes';
import { configureLatestAgentVersion } from './modules/dto';
import { memberRoutes } from './modules/households/members.routes';
import { notificationRoutes } from './modules/notifications/notifications.routes';
import { errorHandler, notFoundHandler } from './middleware/errors';
import { authRoutes } from './modules/auth/auth.routes';
import { gatewayApiRoutes } from './modules/gateways/gateway-api.routes';
import { householdRoutes } from './modules/households/household.routes';
import { configureDevicePepper } from './modules/telemetry/ingest';

export function createApp(env: Env) {
  configureDevicePepper(env.DEVICE_ID_PEPPER);
  configureMailer(env.MAIL_PROVIDER);
  configureAiProvider(env.AI_PROVIDER);
  configureLatestAgentVersion(env.LATEST_AGENT_VERSION);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: env.NODE_ENV !== 'test',
    }),
  );
  app.use((req, res, next) => {
    inc('requests');
    res.on('finish', () => {
      if (res.statusCode >= 500) inc('serverErrors');
      else if (res.statusCode >= 400) inc('clientErrors');
      if (res.statusCode === 401 && req.path.startsWith('/api/v1/auth')) inc('authFailures');
      if (res.statusCode === 401 && req.path.startsWith('/gateway-api')) inc('gatewaySignatureRejected');
    });
    next();
  });
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));

  const limiter = (windowMs: number, limit: number) =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skip: () => env.RATE_LIMIT_DISABLED,
      keyGenerator: (req) => clientKey(req.ip),
      handler: (req, res) => {
        inc('rateLimited');
        res.status(429).json({ error: { code: 'rate_limited', message: 'Too many requests, try again later', requestId: String(req.id) } });
      },
    });

  // Raw body is kept for gateway signature verification.
  const json = express.json({
    limit: '256kb',
    verify: (req, _res, buf) => {
      (req as Request).rawBody = Buffer.from(buf);
    },
  });

  /** Liveness: the process is running. Never touches the database. */
  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });
  /** Readiness: the database is connected and answers a ping. */
  const ready = async (_req: Request, res: express.Response) => {
    let dbUp = mongoose.connection.readyState === 1;
    if (dbUp) {
      try {
        await mongoose.connection.db!.admin().ping();
      } catch {
        dbUp = false;
      }
    }
    res.status(dbUp ? 200 : 503).json({ status: dbUp ? 'ok' : 'degraded', database: dbUp ? 'up' : 'down' });
  };
  app.get('/health/ready', ready);
  app.get('/health', ready);

  /* Gateway machine API — no browser CORS; authenticated by device signatures. */
  app.use('/gateway-api/v1/enroll', limiter(15 * 60_000, 20));
  // Several gateways can share one address (carrier-grade NAT), so the address
  // limit is generous and each authenticated gateway has its own limit.
  app.use('/gateway-api/v1', limiter(60_000, 600), json, gatewayApiRoutes(env));

  /* User API */
  const corsMw = cors({
    origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-HL-Client', 'X-Request-Id', 'Idempotency-Key'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    maxAge: 600,
  });
  app.use('/api', corsMw, json, cookieParser());
  app.use('/api/v1/auth/login', limiter(15 * 60_000, 10));
  app.use('/api/v1/auth/register', limiter(60 * 60_000, 10));
  app.use('/api/v1/auth/refresh', limiter(15 * 60_000, 60));
  app.use('/api/v1/auth/password/reset', limiter(15 * 60_000, 5));
  app.use('/api/v1/auth/password/change', limiter(15 * 60_000, 10));
  app.use('/api/v1/auth/email/verify', limiter(15 * 60_000, 10));
  app.use('/api/v1/auth', authRoutes(env));
  // Password guesses and full exports are limited like sign-in.
  app.use('/api/v1/home-link/account', limiter(15 * 60_000, 10));
  app.use('/api/v1/home-link/invitations', limiter(15 * 60_000, 30));
  app.use(
    '/api/v1/home-link',
    limiter(60_000, 300),
    authenticate(env),
    householdRoutes(env),
    memberRoutes(),
    commandRoutes(),
    notificationRoutes(),
    accountRoutes(env),
  );
  app.use('/api/v1/admin', limiter(60_000, 120), authenticate(env), adminRoutes(env));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
