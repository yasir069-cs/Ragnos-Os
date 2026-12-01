import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { createAuthRouter } from './routes/authRouter.ts';
import { createOracleApiRouter } from './routes/oracleApi.ts';
import { createZktecoAdmsRouter } from './routes/zktecoAdms.ts';
import { isOracleConnected, initOraclePool } from './db/oracle.ts';
import { configuredOrigins } from './security/runtimeConfig.ts';

export interface CreateServerAppOptions {
  isProduction?: boolean;
  trustProxy?: string;
  allowIframeAuth?: boolean;
}

const SAFE_HOST_HEADER_REGEX = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

function getAllowedOrigins(req: Request, isProduction: boolean): Set<string> {
  const allowed = new Set<string>();
  const envOrigins = configuredOrigins();
  for (const origin of envOrigins) {
    allowed.add(origin);
  }
  if (!isProduction) {
    const rawHost = req.get('host')?.trim();
    if (rawHost && SAFE_HOST_HEADER_REGEX.test(rawHost)) {
      allowed.add(`http://${rawHost}`);
      allowed.add(`https://${rawHost}`);
    }
  }
  return allowed;
}

export function createServerApp(options: CreateServerAppOptions = {}) {
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';
  const app = express();

  app.locals.isProduction = isProduction;
  app.locals.allowIframeAuth = !isProduction && (options.allowIframeAuth ?? process.env.ALLOW_DEV_IFRAME_AUTH === 'true');
  app.set('trust proxy', options.trustProxy || process.env.TRUST_PROXY?.trim() || false);
  app.disable('x-powered-by');

  // Remove browser camera/mic/geolocation permission prompts at HTTP header level
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Security headers via Helmet (preserve iframe compatibility for AI Studio preview)
  app.use(
    helmet({
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: isProduction
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
              fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
              imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
              connectSrc: ["'self'"],
              objectSrc: ["'none'"],
              baseUri: ["'self'"],
              formAction: ["'self'"],
              frameAncestors: ["'self'"],
            },
          }
        : false,
    })
  );

  // Strict CORS policy & anti-caching headers for API endpoints
  app.use('/api', (req, res, next) => {
    res.setHeader('X-Request-Id', crypto.randomUUID());
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.vary('Origin');
    if (req.path !== '/oracle/v1/stream') {
      res.setTimeout(30_000);
    }

    const origin = req.get('origin');
    if (origin) {
      const allowed = getAllowedOrigins(req, isProduction);
      if (allowed.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type,Authorization,X-CSRF-Token,X-ZKTeco-Token'
        );
      } else if (!['GET', 'HEAD'].includes(req.method)) {
        res.status(403).json({ ok: false, error: 'ORIGIN_NOT_ALLOWED' });
        return;
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(cookieParser());

  // Rate limiters
  const authLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { ok: false, error: 'RATE_LIMITED' },
  });

  const authMutationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { ok: false, error: 'RATE_LIMITED' },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 600,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { ok: false, error: 'RATE_LIMITED' },
  });

  const admsLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 240,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: 'RATE_LIMITED',
  });

  // ZKTeco ADMS hardware push endpoints (/iclock/cdata, /iclock/getrequest)
  app.use('/iclock', admsLimiter, createZktecoAdmsRouter());

  // JSON parsing with safe payload limit (2MB covers profile photos/signatures cleanly)
  app.use('/api', express.json({ limit: '2mb' }));

  app.use('/api/auth/login', authLoginLimiter);
  app.use('/api/auth/change-password', authMutationLimiter);
  app.use('/api/auth/users', authMutationLimiter);
  app.use('/api', (req, res, next) => {
    if (isProduction && req.path !== '/oracle/v1/health' && !req.secure) {
      res.status(403).json({ ok: false, error: 'HTTPS_REQUIRED' });
      return;
    }
    if (!isProduction || req.path === '/oracle/v1/health' || isOracleConnected()) {
      next();
      return;
    }
    void initOraclePool().then((connected) => {
      if (connected) next();
      else res.status(503).json({ ok: false, error: 'DATABASE_UNAVAILABLE' });
    }).catch(next);
  });
  app.use('/api/auth', apiLimiter, createAuthRouter());
  app.use('/api/oracle/v1', apiLimiter, createOracleApiRouter());
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API_NOT_FOUND' });
  });

  // Centralized error handler — never leak Oracle SQL/stack traces to clients
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const requestId = String(res.getHeader('X-Request-Id') ?? crypto.randomUUID());
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[Ragnos API Error ${requestId}]`, { status });
    }
    if (res.headersSent) return;
    res.status(status >= 400 && status < 600 ? status : 500).json({
      ok: false,
      error: status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 400 ? 'BAD_REQUEST' : 'INTERNAL_ERROR',
      requestId,
    });
  });

  return app;
}
