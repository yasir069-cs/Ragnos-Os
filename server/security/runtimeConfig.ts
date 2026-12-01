import type { Request } from 'express';

export function configuredOrigins(env = process.env): string[] {
  return (env.ALLOWED_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
}

export function isProductionRequest(req: Request): boolean {
  return req.app.locals.isProduction === true;
}

export function assertProductionConfiguration(env = process.env): void {
  if ((env.SESSION_SECRET?.trim().length ?? 0) < 32) {
    throw new Error('Production requires a SESSION_SECRET of at least 32 characters.');
  }

  const origins = configuredOrigins(env);
  if (origins.length === 0 || !origins.every((origin) => {
    try {
      const url = new URL(origin);
      return url.protocol === 'https:' && url.origin === origin;
    } catch {
      return false;
    }
  })) {
    throw new Error('Production requires exact HTTPS origins in ALLOWED_ORIGINS.');
  }

  if (!env.ORACLE_PASSWORD || !(env.ORACLE_CONNECTION_STRING?.trim() || env.ORACLE_CONNECT_STRING?.trim())) {
    throw new Error('Production requires Oracle credentials and ORACLE_CONNECTION_STRING.');
  }
}
