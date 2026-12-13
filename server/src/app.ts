import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { parse as parseYaml } from 'yaml';
import { categoriesRouter, statsRouter, usersRouter } from './admin.js';
import { authRouter, loadUser } from './auth.js';
import type { Db } from './db.js';
import { errorHandler, forbidden, notFound } from './errors.js';
import { createHub } from './events.js';
import { domainAcceptsMail, type MailDomainCheck } from './policy.js';
import { requestsRouter } from './requests.js';

export interface AppOptions {
  secureCookie?: boolean;
  authLimit?: number;
  mailDomainCheck?: MailDomainCheck;
}

export function createApp(db: Db, options: AppOptions = {}) {
  const app = express();
  const hub = createHub();
  app.set('trust proxy', 1);
  // upgrade-insecure-requests would break plain-HTTP local demos opened by IP.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());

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

  app.use('/api', loadUser(db));
  app.use(
    '/api/auth',
    authRouter(db, {
      secureCookie: options.secureCookie ?? false,
      authLimit: options.authLimit ?? 30,
      mailDomainCheck: options.mailDomainCheck ?? domainAcceptsMail,
    }),
  );
  app.use('/api/requests', requestsRouter(db, hub));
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
