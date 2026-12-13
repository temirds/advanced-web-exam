import { Router, type Request, type RequestHandler } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import { currentUser, requireRole, type User } from './auth.js';
import { transaction, type Db } from './db.js';
import { forbidden, HttpError, idParam, notFound, parse, refuseNul } from './errors.js';
import type { Hub } from './events.js';

export const STATUSES = ['new', 'in_progress', 'resolved', 'rejected'] as const;
export type Status = (typeof STATUSES)[number];
export const DISTRICTS = [
  'Almaly',
  'Alatau',
  'Auezov',
  'Bostandyk',
  'Medeu',
  'Nauryzbai',
  'Turksib',
  'Zhetysu',
] as const;

const TRANSITIONS: Record<Status, Status[]> = {
  new: ['in_progress', 'rejected'],
  in_progress: ['resolved', 'rejected'],
  resolved: ['in_progress'],
  rejected: [],
};
/** An open request older than this is overdue. */
export const OVERDUE_HOURS = 72;
export const canTransition = (from: Status, to: Status) => TRANSITIONS[from].includes(to);

/** The file's own first bytes decide its type; the client's header is not trusted. */
export function detectImage(data: Buffer): string | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Re-encodes the image in its own format, which drops EXIF data such as the GPS position. */
export async function cleanImage(data: Buffer): Promise<Buffer> {
  try {
    // rotate() applies the camera orientation before that information is removed.
    return await sharp(data, { limitInputPixels: 40_000_000 }).rotate().toBuffer();
  } catch {
    throw new HttpError(400, 'bad_photo', 'The photo is damaged or too large in pixels');
  }
}

const newRequest = z.object({
  title: z.string().trim().min(5).max(120),
  description: z.string().trim().min(10).max(2000),
  address: z.string().trim().min(3).max(200),
  district: z.enum(DISTRICTS),
  categoryId: idParam,
});

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(STATUSES).optional(),
  district: z.enum(DISTRICTS).optional(),
  category: idParam.optional(),
  mine: z.enum(['true', 'false']).optional(),
  overdue: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const SELECT = `
  SELECT r.id, r.title, r.description, r.address, r.district, r.status,
         r.category_id AS "categoryId", c.name AS category,
         r.author_id AS "authorId", a.name AS author,
         r.assignee_id AS "assigneeId", s.name AS assignee,
         r.photo IS NOT NULL AS "hasPhoto",
         r.created_at AS "createdAt", r.updated_at AS "updatedAt"
  FROM requests r
  JOIN categories c ON c.id = r.category_id
  JOIN users a ON a.id = r.author_id
  LEFT JOIN users s ON s.id = r.assignee_id`;

export function requestsRouter(db: Db, hub: Hub, limits: { writes: RequestHandler }): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 10, parts: 11, fieldSize: 16 * 1024 },
  });

  router.use((req, _res, next) => {
    currentUser(req);
    next();
  });

  /** Loads a request the user may read. Someone else's request is reported as missing. */
  async function findVisible(req: Request) {
    const user = currentUser(req);
    const id = parse(idParam, req.params.id);
    const { rows } = await db.query(`${SELECT} WHERE r.id = $1`, [id]);
    const found = rows[0];
    if (!found || (user.role === 'citizen' && found.authorId !== user.id)) throw notFound();
    return found;
  }

  router.get('/', async (req, res) => {
    const user = currentUser(req);
    const query = parse(listQuery, req.query);
    const where: string[] = [];
    const values: unknown[] = [];
    const add = (condition: (p: string) => string, value: unknown) => {
      values.push(value);
      where.push(condition(`$${values.length}`));
    };

    if (user.role === 'citizen') add((p) => `r.author_id = ${p}`, user.id);
    else if (query.mine === 'true') add((p) => `r.assignee_id = ${p}`, user.id);
    if (query.overdue === 'true') {
      add(
        (p) => `r.status IN ('new','in_progress') AND r.created_at < now() - make_interval(hours => ${p})`,
        OVERDUE_HOURS,
      );
    }
    if (query.status) add((p) => `r.status = ${p}`, query.status);
    if (query.district) add((p) => `r.district = ${p}`, query.district);
    if (query.category) add((p) => `r.category_id = ${p}`, query.category);
    if (query.q) {
      // Escape LIKE wildcards so the user's text is matched literally.
      const pattern = `%${query.q.replace(/[\\%_]/g, '\\$&')}%`;
      add((p) => `(r.title || ' ' || r.address) ILIKE ${p}`, pattern);
    }

    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const count = await db.query(`SELECT count(*)::int AS total FROM requests r ${filter}`, values);
    const { rows } = await db.query(
      `${SELECT} ${filter} ORDER BY r.created_at DESC, r.id DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, query.pageSize, (query.page - 1) * query.pageSize],
    );
    res.json({ items: rows, total: count.rows[0].total, page: query.page, pageSize: query.pageSize });
  });

  router.post('/', limits.writes, upload.single('photo'), async (req, res) => {
    const user = currentUser(req);
    refuseNul(req.body);
    const input = parse(newRequest, req.body);
    const photoType = req.file ? detectImage(req.file.buffer) : null;
    if (req.file && !photoType) throw new HttpError(400, 'bad_photo', 'Photo must be a JPEG, PNG or WebP image');

    const photo = req.file ? await cleanImage(req.file.buffer) : null;

    const id = await transaction(db, async (client) => {
      const category = await client.query('SELECT 1 FROM categories WHERE id = $1 AND active', [input.categoryId]);
      if (!category.rowCount) throw new HttpError(400, 'bad_category', 'This category is not available');
      const { rows } = await client.query(
        `INSERT INTO requests (title, description, address, district, category_id, author_id, photo, photo_type)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [input.title, input.description, input.address, input.district, input.categoryId, user.id, photo, photoType],
      );
      await client.query(`INSERT INTO status_events (request_id, actor_id, to_status) VALUES ($1,$2,'new')`, [
        rows[0].id,
        user.id,
      ]);
      return rows[0].id as number;
    });

    hub.publish({ type: 'created', requestId: id, authorId: user.id });
    const { rows } = await db.query(`${SELECT} WHERE r.id = $1`, [id]);
    res.status(201).location(`/api/requests/${id}`).json(rows[0]);
  });

  router.get('/:id', async (req, res) => {
    const found = await findVisible(req);
    const history = await db.query(
      `SELECT e.from_status AS "from", e.to_status AS "to", e.note, e.created_at AS "createdAt", u.name AS actor
       FROM status_events e JOIN users u ON u.id = e.actor_id WHERE e.request_id = $1 ORDER BY e.id`,
      [found.id],
    );
    res.json({ ...found, history: history.rows });
  });

  router.get('/:id/photo', async (req, res) => {
    const found = await findVisible(req);
    const { rows } = await db.query('SELECT photo, photo_type FROM requests WHERE id = $1', [found.id]);
    if (!rows[0]?.photo) throw notFound();
    res.set('Cache-Control', 'private, max-age=86400').type(rows[0].photo_type).send(rows[0].photo);
  });

  router.patch('/:id/status', async (req, res) => {
    const user = currentUser(req);
    const id = parse(idParam, req.params.id);
    const { status, note } = parse(
      z.object({ status: z.enum(STATUSES), note: z.string().trim().max(500).optional() }),
      req.body,
    );
    if (status === 'rejected' && !note) throw new HttpError(400, 'reason_required', 'Say why the request is rejected');

    const authorId = await transaction(db, async (client) => {
      // The row lock makes a second, simultaneous change wait and then see the new status.
      const { rows } = await client.query(
        'SELECT status, author_id, assignee_id FROM requests WHERE id = $1 FOR UPDATE',
        [id],
      );
      const row = rows[0];
      if (!row || (user.role === 'citizen' && row.author_id !== user.id)) throw notFound();
      // A citizen may only reopen their own resolved request.
      const reopening = row.status === 'resolved' && status === 'in_progress';
      if (user.role === 'citizen' && !reopening) throw forbidden();
      if (user.role === 'staff' && row.assignee_id !== user.id) throw forbidden();
      if (!canTransition(row.status, status)) {
        throw new HttpError(409, 'bad_transition', `A request cannot go from ${row.status} to ${status}`);
      }
      await client.query('UPDATE requests SET status = $1, updated_at = now() WHERE id = $2', [status, id]);
      await client.query(
        'INSERT INTO status_events (request_id, actor_id, from_status, to_status, note) VALUES ($1,$2,$3,$4,$5)',
        [id, user.id, row.status, status, note || null],
      );
      if (reopening && row.assignee_id !== null) {
        const released = await client.query(
          `UPDATE requests SET assignee_id = NULL WHERE id = $1
           AND NOT EXISTS (SELECT 1 FROM users WHERE id = $2 AND role IN ('staff','admin'))`,
          [id, row.assignee_id],
        );
        if (released.rowCount) {
          await client.query(
            `INSERT INTO status_events (request_id, actor_id, from_status, to_status, note)
             VALUES ($1,$2,$3,$3,'Unassigned: no longer on staff')`,
            [id, user.id, status],
          );
        }
      }
      return row.author_id as number;
    });

    hub.publish({ type: 'updated', requestId: id, authorId });
    res.json((await db.query(`${SELECT} WHERE r.id = $1`, [id])).rows[0]);
  });

  router.put('/:id/assignee', requireRole('staff', 'admin'), async (req, res) => {
    const user = currentUser(req);
    const id = parse(idParam, req.params.id);
    const { assigneeId } = parse(z.object({ assigneeId: idParam.nullable() }), req.body);
    if (user.role === 'staff' && assigneeId !== null && assigneeId !== user.id) throw forbidden();

    const authorId = await transaction(db, async (client) => {
      // Locking the row settles a race between two people taking the same request.
      const { rows } = await client.query(
        'SELECT status, author_id, assignee_id FROM requests WHERE id = $1 FOR UPDATE',
        [id],
      );
      const row = rows[0];
      if (!row) throw notFound();
      if (user.role === 'staff' && row.assignee_id !== null && row.assignee_id !== user.id) {
        throw new HttpError(409, 'already_taken', 'Someone else has already taken this request');
      }
      if (row.status !== 'new' && row.status !== 'in_progress') {
        throw new HttpError(409, 'closed', 'A closed request cannot be reassigned');
      }
      if (row.assignee_id === assigneeId) return row.author_id as number;

      let note = 'Unassigned';
      if (assigneeId !== null) {
        // FOR SHARE keeps the role from changing until the assignment is saved.
        const staff = await client.query(
          `SELECT name FROM users WHERE id = $1 AND role IN ('staff','admin') FOR SHARE`,
          [assigneeId],
        );
        if (!staff.rowCount) throw new HttpError(400, 'bad_assignee', 'Only staff can be assigned');
        note = `Assigned to ${staff.rows[0].name}`;
      }
      await client.query('UPDATE requests SET assignee_id = $1, updated_at = now() WHERE id = $2', [assigneeId, id]);
      await client.query(
        'INSERT INTO status_events (request_id, actor_id, from_status, to_status, note) VALUES ($1,$2,$3,$3,$4)',
        [id, user.id, row.status, note],
      );
      return row.author_id as number;
    });

    hub.publish({ type: 'updated', requestId: id, authorId });
    res.json((await db.query(`${SELECT} WHERE r.id = $1`, [id])).rows[0]);
  });

  router.get('/:id/comments', async (req, res) => {
    const found = await findVisible(req);
    const { rows } = await db.query(
      `SELECT m.id, m.body, m.created_at AS "createdAt", u.name AS author, u.role
       FROM comments m JOIN users u ON u.id = m.author_id WHERE m.request_id = $1 ORDER BY m.id`,
      [found.id],
    );
    res.json(rows);
  });

  router.post('/:id/comments', limits.writes, async (req, res) => {
    const user: User = currentUser(req);
    const found = await findVisible(req);
    const { body } = parse(z.object({ body: z.string().trim().min(1).max(1000) }), req.body);
    const { rows } = await db.query(
      `INSERT INTO comments (request_id, author_id, body) VALUES ($1,$2,$3)
       RETURNING id, body, created_at AS "createdAt"`,
      [found.id, user.id, body],
    );
    hub.publish({ type: 'commented', requestId: found.id, authorId: found.authorId });
    res.status(201).json({ ...rows[0], author: user.name, role: user.role });
  });

  return router;
}
