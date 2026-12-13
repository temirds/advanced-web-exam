import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { Db } from './db.js';
import { forbidden, HttpError, parse } from './errors.js';
import { audit } from './audit.js';
import { limiter } from './limits.js';
import { passwordProblems, type MailDomainCheck } from './policy.js';

export type Role = 'citizen' | 'staff' | 'admin';
export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
    session?: Session;
  }
}

const COOKIE = 'session';
// Absolute lifetime of a session, however active it is.
const SESSION_MS = 8 * 60 * 60 * 1000;
// Only the hash is stored, so a leaked database does not leak usable sessions.
/** cookie-parser can turn a crafted cookie into an object, so anything but a string is ignored. */
const sessionToken = (req: Request): string | undefined =>
  typeof req.cookies?.[COOKIE] === 'string' ? req.cookies[COOKIE] : undefined;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export interface Session {
  user: User;
  tokenHash: string;
  /** Seconds left before the idle limit ends the session. */
  expiresIn: number;
}

export async function findSession(db: Db, tokenHash: string, idleSeconds: number): Promise<Session | null> {
  const { rows } = await db.query(
    `SELECT u.id, u.email, u.name, u.role,
            greatest(0, ceil(extract(epoch FROM s.last_activity_at + make_interval(secs => $2) - now())))::int AS left
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()
       AND s.last_activity_at > now() - make_interval(secs => $2)`,
    [tokenHash, idleSeconds],
  );
  if (!rows[0]) return null;
  const { left, ...user } = rows[0];
  return { user, tokenHash, expiresIn: left };
}

/**
 * Attaches req.user when the session is valid. Reading does not extend it: the client refetches by itself
 * after live events, and that must not keep an abandoned screen signed in. Writes are actions of a person.
 */
export function loadUser(db: Db, idleSeconds: number): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = sessionToken(req);
      const session = token ? await findSession(db, hash(token), idleSeconds) : null;
      if (session) {
        req.user = session.user;
        req.session = session;
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
          await db.query('UPDATE sessions SET last_activity_at = now() WHERE token_hash = $1', [session.tokenHash]);
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function currentUser(req: Request): User {
  if (!req.user) throw new HttpError(401, 'unauthenticated', 'Please sign in');
  return req.user;
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    const user = currentUser(req);
    next(roles.includes(user.role) ? undefined : forbidden());
  };
}

const email = z.string().trim().toLowerCase().email().max(200);
// Signing in only needs the values; the strength rules apply when an account is created.
const credentials = z.object({ email, password: z.string().min(1).max(200) });
const registration = credentials.extend({ name: z.string().trim().min(2).max(80) }).superRefine((input, context) => {
  const problems = passwordProblems(input.password, input.email);
  if (problems.length) {
    context.addIssue({ code: 'custom', path: ['password'], message: `The password needs: ${problems.join(', ')}` });
  }
});

export function authRouter(
  db: Db,
  options: {
    secureCookie: boolean;
    authLimit: number;
    accountLimit: number;
    mailDomainCheck: MailDomainCheck;
    idleSeconds: number;
    registerLimit: number;
  },
): Router {
  const router = Router();
  const dummyHash = bcrypt.hashSync(randomBytes(16).toString('hex'), 10);
  const perAddress = limiter(options.authLimit);
  // Counts failures per account too, so changing the client address does not give unlimited guesses.
  const perAccount = limiter(options.accountLimit, {
    skipSuccessfulRequests: true,
    keyGenerator: (req) =>
      String(req.body?.email ?? '')
        .trim()
        .toLowerCase(),
  });
  const cookie = { httpOnly: true, sameSite: 'lax', secure: options.secureCookie, path: '/' } as const;

  /** What the client needs to know about the signed-in person and how long they may stay idle. */
  const profile = (user: User, expiresIn = options.idleSeconds) => ({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    idleSeconds: options.idleSeconds,
    expiresIn,
  });

  async function startSession(req: Request, res: Response, userId: number) {
    // Signing in replaces the session this browser already had.
    const previous = sessionToken(req);
    if (previous) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash(previous)]);
    const token = randomBytes(32).toString('base64url');
    await db.query(
      'DELETE FROM sessions WHERE expires_at <= now() OR last_activity_at <= now() - make_interval(secs => $1)',
      [options.idleSeconds],
    );
    await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
      hash(token),
      userId,
      new Date(Date.now() + SESSION_MS),
    ]);
    res.cookie(COOKIE, token, { ...cookie, maxAge: SESSION_MS });
  }

  router.post('/register', limiter(options.registerLimit), async (req, res) => {
    const { email, password, name } = parse(registration, req.body);
    if (!(await options.mailDomainCheck(email.split('@')[1]!))) {
      throw new HttpError(400, 'bad_email_domain', 'This email domain cannot receive mail. Check the spelling.');
    }
    const { rows } = await db.query(
      `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id, email, name, role`,
      [email, name, await bcrypt.hash(password, 10)],
    );
    if (!rows[0]) throw new HttpError(409, 'email_taken', 'An account with this email already exists');
    await startSession(req, res, rows[0].id);
    audit('registered', { userId: rows[0].id, ip: req.ip });
    res.status(201).json(profile(rows[0]));
  });

  router.post('/login', perAddress, perAccount, async (req, res) => {
    const { email, password } = parse(credentials, req.body);
    const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = rows[0];
    const matches = await bcrypt.compare(password, user?.password_hash ?? dummyHash);
    if (!user || !matches) {
      audit('login_failed', { email, ip: req.ip });
      throw new HttpError(401, 'bad_credentials', 'Wrong email or password');
    }
    await startSession(req, res, user.id);
    audit('login', { userId: user.id, ip: req.ip });
    res.json(profile(user));
  });

  router.post('/logout', async (req, res) => {
    const token = sessionToken(req);
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
    if (req.user) audit('logout', { userId: req.user.id });
    res.clearCookie(COOKIE, cookie).status(204).end();
  });

  router.get('/me', (req, res) => {
    res.json(profile(currentUser(req), req.session!.expiresIn));
  });

  // Sent by the client while the person uses the page; loadUser has already extended the session.
  // The client reports about every 15 seconds; far more than that is not a person.
  const activity = limiter(300, { keyGenerator: (req) => req.session?.tokenHash ?? 'anonymous' });
  router.post('/activity', activity, (req, res) => {
    currentUser(req);
    res.status(204).end();
  });

  return router;
}
