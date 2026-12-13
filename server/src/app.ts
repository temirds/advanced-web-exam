import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { parse as parseYaml } from 'yaml';
import { categoriesRouter, statsRouter, usersRouter } from './admin.js';
import { authRouter, findSession, loadUser } from './auth.js';
import type { Db } from './db.js';
import { errorHandler, forbidden, notFound, refuseNul } from './errors.js';
import { createHub } from './events.js';
import { limiter } from './limits.js';
import { domainAcceptsMail, type MailDomainCheck } from './policy.js';
import { requestsRouter } from './requests.js';

export interface AppOptions {
  secureCookie?: boolean;
  authLimit?: number;
  accountLimit?: number;
  writeLimit?: number;
  createLimit?: number;
  registerLimit?: number;
  idleSeconds?: number;
  trustProxy?: number;
  mailDomainCheck?: MailDomainCheck;
}

export function createApp(db: Db, options: AppOptions = {}) {
  const app = express();
  const idleSeconds = options.idleSeconds ?? 60;
  const hub = createHub(async (tokenHash) => (await findSession(db, tokenHash, idleSeconds))?.user ?? null);
  // X-Forwarded-For is believed only for this many proxies; otherwise a client could invent its address.
  app.set('trust proxy', options.trustProxy ?? 0);
  // upgrade-insecure-requests would break plain-HTTP local demos opened by IP.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());
  app.use((req, _res, next) => {
    refuseNul([req.originalUrl.includes('%00') ? '\0' : '', req.body]);
    next();
  });

  // CSRF defence in addition to SameSite: a write coming from another origin is refused.
  app.use((req, _res, next) => {
    const origin = req.get('origin');
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !origin) return next();
    let host: string | undefined;
    try {
      host = new URL(origin).host;
    } catch {
      host = undefined;
    }
    next(host === req.get('host') ? undefined : forbidden());
  });

  // Personal data must not stay in the browser or a proxy cache after sign-out.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'database unavailable' });
    }
  });

  const spec = parseYaml(readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8'));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));

  app.use('/api', loadUser(db, idleSeconds));
  app.use(
    '/api/auth',
    authRouter(db, {
      secureCookie: options.secureCookie ?? false,
      authLimit: options.authLimit ?? 30,
      accountLimit: options.accountLimit ?? 10,
      idleSeconds,
      registerLimit: options.registerLimit ?? 10,
      mailDomainCheck: options.mailDomainCheck ?? domainAcceptsMail,
    }),
  );
  const writes = limiter(options.writeLimit ?? 60, { keyGenerator: (req) => String(req.user!.id) });
  const creations = limiter(options.createLimit ?? 10, {
    windowMs: 60 * 60 * 1000,
    keyGenerator: (req) => String(req.user!.id),
  });
  app.use('/api/requests', requestsRouter(db, hub, { writes, creations }));
  app.use('/api/categories', categoriesRouter(db));
  app.use('/api/users', usersRouter(db));
  app.use('/api/stats', statsRouter(db));
  app.use('/api/events', hub.router);
  app.use('/api', (_req, _res, next) => next(notFound()));

  // In production the built client is served from the same origin.
  const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: webDist }));
  }

  app.use(errorHandler);
  return Object.assign(app, { hub });
}
