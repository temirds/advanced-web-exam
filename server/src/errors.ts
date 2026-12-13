import type { ErrorRequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = () => new HttpError(404, 'not_found', 'Not found');
export const forbidden = () => new HttpError(403, 'forbidden', 'You do not have permission to do this');

/** Validates untrusted input; a failure becomes a 400 with per-field details. */
export function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  return schema.parse(input);
}

export const idParam = z.coerce.number().int().positive().max(2_147_483_647);

// Express recognises an error handler by its four parameters, so the unused one stays.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const send = (status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details } });

  if (error instanceof z.ZodError) {
    const details = error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    return send(400, 'validation_error', 'Some fields are invalid', details);
  }
  if (error instanceof HttpError) return send(error.status, error.code, error.message);
  if (error instanceof multer.MulterError) {
    const tooBig = error.code === 'LIMIT_FILE_SIZE';
    return send(tooBig ? 413 : 400, 'upload_error', tooBig ? 'Photo must be 2 MB or smaller' : error.message);
  }
  if (error?.type === 'entity.parse.failed') return send(400, 'bad_json', 'Request body is not valid JSON');
  if (error?.type === 'entity.too.large') return send(413, 'too_large', 'Request body is too large');

  console.error(error);
  return send(500, 'internal_error', 'Something went wrong on the server');
};

/** PostgreSQL cannot store NUL characters; refuse them instead of failing with a 500. */
export function refuseNul(input: unknown): void {
  if (/\\u0000/.test(JSON.stringify(input ?? '')))
    throw new HttpError(400, 'bad_input', 'Input contains a forbidden character');
}
