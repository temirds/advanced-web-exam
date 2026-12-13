import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireRole } from './auth.js';
import type { Db } from './db.js';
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
    const { rows } = await db.query('UPDATE users SET role = $1 WHERE id = $2 RETURNING id, email, name, role', [
      role,
      id,
    ]);
    if (!rows[0]) throw notFound();
    // A demoted employee must not stay assigned to open requests.
    if (role === 'citizen') await db.query('UPDATE requests SET assignee_id = NULL WHERE assignee_id = $1', [id]);
    res.json(rows[0]);
  });

  return router;
}

export function statsRouter(db: Db): Router {
  const router = Router();

  router.get('/', requireRole('staff', 'admin'), async (_req, res) => {
    const [byStatus, byCategory, resolution] = await Promise.all([
      db.query('SELECT status, count(*)::int AS count FROM requests GROUP BY status ORDER BY status'),
      db.query(
        `SELECT c.name AS category, count(*)::int AS count FROM requests r
         JOIN categories c ON c.id = r.category_id GROUP BY c.name ORDER BY count DESC, c.name`,
      ),
      db.query(
        `SELECT round((avg(extract(epoch FROM e.created_at - r.created_at)) / 3600)::numeric, 1)::float AS hours
         FROM status_events e JOIN requests r ON r.id = e.request_id WHERE e.to_status = 'resolved'`,
      ),
    ]);
    res.json({ byStatus: byStatus.rows, byCategory: byCategory.rows, avgResolutionHours: resolution.rows[0].hours });
  });

  return router;
}
