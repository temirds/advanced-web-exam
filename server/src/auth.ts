import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { Db } from './db.js';
import { forbidden, HttpError, parse } from './errors.js';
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
  }
}

const COOKIE = 'session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
// Only the hash is stored, so a leaked database does not leak usable sessions.
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Attaches req.user when the session cookie is valid. */
export function loadUser(db: Db): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = req.cookies?.[COOKIE];
      if (token) {
        const { rows } = await db.query(
          `SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.expires_at > now()`,
          [hash(token)],
        );
        req.user = rows[0];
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
  options: { secureCookie: boolean; authLimit: number; accountLimit: number; mailDomainCheck: MailDomainCheck },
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

  async function startSession(res: Response, userId: number) {
    const token = randomBytes(32).toString('base64url');
    await db.query('DELETE FROM sessions WHERE expires_at <= now()');
    await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
      hash(token),
      userId,
      new Date(Date.now() + SESSION_MS),
    ]);
    res.cookie(COOKIE, token, { ...cookie, maxAge: SESSION_MS });
  }

  router.post('/register', perAddress, async (req, res) => {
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
    await startSession(res, rows[0].id);
    res.status(201).json(rows[0]);
  });

  router.post('/login', perAddress, perAccount, async (req, res) => {
    const { email, password } = parse(credentials, req.body);
    const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = rows[0];
    const matches = await bcrypt.compare(password, user?.password_hash ?? dummyHash);
    if (!user || !matches) {
      throw new HttpError(401, 'bad_credentials', 'Wrong email or password');
    }
    await startSession(res, user.id);
    res.json({ id: user.id, email: user.email, name: user.name, role: user.role });
  });

  router.post('/logout', async (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
    res.clearCookie(COOKIE, cookie).status(204).end();
  });

  router.get('/me', (req, res) => {
    res.json(currentUser(req));
  });

  return router;
}
