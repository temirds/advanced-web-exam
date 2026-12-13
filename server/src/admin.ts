import { Router } from 'express';
import { z } from 'zod';
import { audit } from './audit.js';
import { currentUser, requireRole } from './auth.js';
import { transaction, type Db } from './db.js';
import { OVERDUE_HOURS } from './requests.js';
import { HttpError, idParam, notFound, parse } from './errors.js';

const categoryName = z.string().trim().min(2).max(60);

export function categoriesRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const user = currentUser(req);
    const { rows } = await db.query('SELECT id, name, active FROM categories WHERE active OR $1 ORDER BY name', [
      user.role === 'admin',
    ]);
    res.json(rows);
  });

  router.post('/', requireRole('admin'), async (req, res) => {
    const { name } = parse(z.object({ name: categoryName }), req.body);
    const { rows } = await db.query(
      'INSERT INTO categories (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING id, name, active',
      [name],
    );
    if (!rows[0]) throw new HttpError(409, 'category_exists', 'This category already exists');
    res.status(201).json(rows[0]);
  });

  router.patch('/:id', requireRole('admin'), async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { active } = parse(z.object({ active: z.boolean() }), req.body);
    const { rows } = await db.query('UPDATE categories SET active = $1 WHERE id = $2 RETURNING id, name, active', [
      active,
      id,
    ]);
    if (!rows[0]) throw notFound();
    res.json(rows[0]);
  });

  return router;
}

export function usersRouter(db: Db): Router {
  const router = Router();
  router.use(requireRole('admin'));

  router.get('/', async (_req, res) => {
    const { rows } = await db.query('SELECT id, email, name, role FROM users ORDER BY role, name');
    res.json(rows);
  });

  router.patch('/:id/role', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { role } = parse(z.object({ role: z.enum(['citizen', 'staff', 'admin']) }), req.body);
    if (id === currentUser(req).id) throw new HttpError(409, 'own_role', 'You cannot change your own role');
    const rows = await transaction(db, async (client) => {
      const updated = await client.query('UPDATE users SET role = $1 WHERE id = $2 RETURNING id, email, name, role', [
        role,
        id,
      ]);
      if (!updated.rowCount) throw notFound();
      // A demoted employee leaves their open requests; finished ones keep the history of who did them.
      if (role === 'citizen') {
        await client.query(
          `WITH released AS (
             UPDATE requests SET assignee_id = NULL, updated_at = now()
             WHERE assignee_id = $1 AND status IN ('new','in_progress') RETURNING id, status
           )
           INSERT INTO status_events (request_id, actor_id, from_status, to_status, note)
           SELECT id, $2, status, status, 'Unassigned after a role change' FROM released`,
          [id, currentUser(req).id],
        );
      }
      return updated.rows;
    });
    audit('role_changed', { userId: id, role, by: currentUser(req).id });
    res.json(rows[0]);
  });

  return router;
}

export function statsRouter(db: Db): Router {
  const router = Router();

  router.get('/', requireRole('staff', 'admin'), async (_req, res) => {
    const [byStatus, byCategory, resolution, response, waiting] = await Promise.all([
      db.query('SELECT status, count(*)::int AS count FROM requests GROUP BY status ORDER BY status'),
      db.query(
        `SELECT c.name AS category, count(*)::int AS count FROM requests r
         JOIN categories c ON c.id = r.category_id GROUP BY c.name ORDER BY count DESC, c.name`,
      ),
      // Each request counts once, by its first resolution, even if it was reopened later.
      db.query(
        `SELECT round((avg(extract(epoch FROM first - created_at)) / 3600)::numeric, 1)::float AS hours FROM (
           SELECT r.created_at, min(e.created_at) AS first FROM status_events e
           JOIN requests r ON r.id = e.request_id WHERE e.to_status = 'resolved' GROUP BY r.id
         ) t`,
      ),
      db.query(
        `SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first - created_at)) / 3600)::numeric, 1)::float AS hours FROM (
           SELECT r.created_at, min(e.created_at) AS first FROM status_events e
           JOIN requests r ON r.id = e.request_id WHERE e.to_status = 'in_progress' GROUP BY r.id
         ) t`,
      ),
      db.query(
        `SELECT count(*) FILTER (WHERE assignee_id IS NULL AND created_at < now() - interval '24 hours')::int AS unassigned,
                count(*) FILTER (WHERE created_at < now() - make_interval(hours => $1))::int AS overdue
         FROM requests WHERE status IN ('new','in_progress')`,
        [OVERDUE_HOURS],
      ),
    ]);
    res.json({
      byStatus: byStatus.rows,
      byCategory: byCategory.rows,
      avgResolutionHours: resolution.rows[0].hours,
      medianResponseHours: response.rows[0].hours,
      unassignedOverDay: waiting.rows[0].unassigned,
      overdue: waiting.rows[0].overdue,
    });
  });

  return router;
}
