import type { RequestHandler } from 'express';
import { audit } from './audit.js';
import { rateLimit, type Options } from 'express-rate-limit';

/** A fixed window limiter answering with the common error shape. Counters live in this process. */
export function limiter(limit: number, options: Partial<Options> = {}): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      audit('rate_limited', { path: req.originalUrl, ip: req.ip });
      res.status(429).json({ error: { code: 'rate_limited', message: 'Too many attempts, try again later' } });
    },
    ...options,
  });
}
