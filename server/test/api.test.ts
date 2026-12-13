import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createPool, migrate } from '../src/db.js';
import { passwordProblems } from '../src/policy.js';
import { canSee } from '../src/events.js';
import { canTransition } from '../src/requests.js';
import { DEMO_PASSWORD, seed } from '../src/seed.js';

const db = createPool(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/cityreq_test');
// DNS is replaced so that tests do not depend on the network.
const app = createApp(db, { authLimit: 1000, mailDomainCheck: async (domain) => domain !== 'no-mail.test' });

async function signIn(email: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password: DEMO_PASSWORD }).expect(200);
  return agent;
}

async function registerCitizen(email: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/register').send({ email, name: 'Test Person', password: PASSWORD }).expect(201);
  return agent;
}

const PASSWORD = 'Long-enough-7';
const draft = {
  title: 'Broken bench in the park',
  description: 'One plank is missing from the bench.',
  address: 'Kabanbay Batyr St 1',
  district: 'Medeu',
  categoryId: '1',
};
const picture = () => sharp({ create: { width: 4, height: 4, channels: 3, background: '#333' } });
let PNG: Buffer;

beforeAll(async () => {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(db);
  PNG = await picture().png().toBuffer();
});
beforeEach(async () => {
  await db.query('TRUNCATE users, sessions, categories, requests, comments, status_events RESTART IDENTITY CASCADE');
  await seed(db);
});
afterAll(() => db.end());

describe('rules', () => {
  it('allows only the documented status transitions', () => {
    expect(canTransition('new', 'in_progress')).toBe(true);
    expect(canTransition('resolved', 'in_progress')).toBe(true);
    expect(canTransition('new', 'resolved')).toBe(false);
    expect(canTransition('rejected', 'new')).toBe(false);
  });

  it('sends live events about a request only to its author and staff', () => {
    const user = { id: 2, email: 'x@example.com', name: 'x' };
    expect(canSee({ ...user, role: 'citizen' }, { authorId: 1 })).toBe(false);
    expect(canSee({ ...user, role: 'staff' }, { authorId: 1 })).toBe(true);
  });
});

describe('authentication', () => {
  it('registers a citizen, keeps the session and ends it on logout', async () => {
    const agent = await registerCitizen('New@Example.com');
    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body).toMatchObject({ email: 'new@example.com', role: 'citizen' });
    await agent.post('/api/auth/logout').expect(204);
    await agent.get('/api/auth/me').expect(401);
  });

  it('rejects a duplicate email, a weak password and a wrong password', async () => {
    const register = (body: object) => request(app).post('/api/auth/register').send(body);
    await register({ email: 'citizen@example.com', name: 'Copy', password: PASSWORD }).expect(409);
    const weak = await register({ email: 'a@example.com', name: 'Al', password: 'short' }).expect(400);
    expect(weak.body.error.details[0].field).toBe('password');
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'citizen@example.com', password: 'wrong-password' })
      .expect(401);
  });

  it('refuses a badly formed address and a domain that cannot receive mail', async () => {
    const register = (email: string) =>
      request(app).post('/api/auth/register').send({ email, name: 'Test Person', password: PASSWORD });
    await register('not-an-email').expect(400);
    const typo = await register('someone@no-mail.test').expect(400);
    expect(typo.body.error.code).toBe('bad_email_domain');
  });

  it('describes exactly what a weak password is missing', () => {
    expect(passwordProblems('Long-enough-7', 'ann@example.com')).toEqual([]);
    expect(passwordProblems('alllowercase', 'ann@example.com')).toEqual(['an uppercase letter', 'a digit']);
    expect(passwordProblems('Password-123', 'ann@example.com')[0]).toContain('common');
    expect(passwordProblems('Aidana-2026-x', 'aidana@example.com')).toEqual(['not your email name']);
    expect(passwordProblems('Жж1'.repeat(15), 'ann@example.com')).toContain('no longer than 72 bytes');
  });

  it('refuses a forged cookie, an expired session and a write from a foreign origin', async () => {
    await request(app).get('/api/requests').set('Cookie', 'session=forged').expect(401);
    const agent = await signIn('citizen@example.com');
    await agent.post('/api/auth/logout').set('Origin', 'https://evil.example').expect(403);
    await db.query(`UPDATE sessions SET expires_at = now() - interval '1 minute'`);
    await agent.get('/api/auth/me').expect(401);
  });
});

describe('requests', () => {
  it('creates a request with a photo and serves it back', async () => {
    const agent = await signIn('citizen@example.com');
    const created = await agent.post('/api/requests').field(draft).attach('photo', PNG, 'a.png').expect(201);
    expect(created.body).toMatchObject({ status: 'new', hasPhoto: true });
    const photo = await agent.get(`/api/requests/${created.body.id}/photo`).expect(200);
    expect(photo.headers['content-type']).toBe('image/png');
  });

  it('removes photo metadata such as the GPS position', async () => {
    const agent = await signIn('citizen@example.com');
    const withExif = await picture()
      .withExif({ IFD0: { Copyright: 'secret-location' } })
      .jpeg()
      .toBuffer();
    const created = await agent.post('/api/requests').field(draft).attach('photo', withExif, 'a.jpg').expect(201);
    const stored = await agent.get(`/api/requests/${created.body.id}/photo`).expect(200);
    expect((await sharp(stored.body).metadata()).exif).toBeUndefined();
  });

  it('rejects invalid fields, a fake image and an oversized photo', async () => {
    const agent = await signIn('citizen@example.com');
    await agent
      .post('/api/requests')
      .field({ ...draft, title: 'x' })
      .expect(400);
    await agent.post('/api/requests').field(draft).attach('photo', Buffer.from('<svg/>'), 'a.png').expect(400);
    const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    await agent.post('/api/requests').field(draft).attach('photo', big, 'a.png').expect(413);
  });

  it("hides one citizen's request, photo and comments from another", async () => {
    const other = await registerCitizen('other@example.com');
    const list = await other.get('/api/requests').expect(200);
    expect(list.body.total).toBe(0);
    await other.get('/api/requests/1').expect(404);
    await other.get('/api/requests/1/photo').expect(404);
    await other.get('/api/requests/1/comments').expect(404);
    await other.post('/api/requests/1/comments').send({ body: 'hi' }).expect(404);
  });

  it('paginates, filters and matches search text literally', async () => {
    const agent = await signIn('staff@example.com');
    const page = await agent.get('/api/requests?pageSize=2&page=3').expect(200);
    expect(page.body).toMatchObject({ total: 24, page: 3 });
    expect(page.body.items).toHaveLength(2);
    expect((await agent.get('/api/requests?status=resolved')).body.total).toBe(7);
    expect((await agent.get('/api/requests?q=abai')).body.total).toBe(2);
    expect((await agent.get('/api/requests').query({ q: '%' })).body.total).toBe(0);
    await agent.get('/api/requests?pageSize=1000').expect(400);
  });

  it('lets only one staff member take a request', async () => {
    const admin = await signIn('admin@example.com');
    const second = await registerCitizen('second@example.com');
    const secondId = (await second.get('/api/auth/me')).body.id;
    await admin.patch(`/api/users/${secondId}/role`).send({ role: 'staff' }).expect(200);
    const first = await signIn('staff@example.com');
    const firstId = (await first.get('/api/auth/me')).body.id;

    const results = await Promise.all([
      first.put('/api/requests/1/assignee').send({ assigneeId: firstId }),
      second.put('/api/requests/1/assignee').send({ assigneeId: secondId }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('enforces who may change status and records the history', async () => {
    const citizen = await signIn('citizen@example.com');
    const staff = await signIn('staff@example.com');
    await citizen.patch('/api/requests/1/status').send({ status: 'in_progress' }).expect(403);
    await staff.patch('/api/requests/1/status').send({ status: 'in_progress' }).expect(403);
    const staffId = (await staff.get('/api/auth/me')).body.id;
    await staff.put('/api/requests/1/assignee').send({ assigneeId: staffId }).expect(200);
    await staff.patch('/api/requests/1/status').send({ status: 'resolved' }).expect(409);
    await staff.patch('/api/requests/1/status').send({ status: 'in_progress' }).expect(200);
    const detail = await citizen.get('/api/requests/1').expect(200);
    expect(detail.body.history.at(-1)).toMatchObject({ from: 'new', to: 'in_progress' });
  });
});

describe('administration', () => {
  it('keeps admin endpoints closed to citizens and staff', async () => {
    const staff = await signIn('staff@example.com');
    await staff.get('/api/users').expect(403);
    await staff.post('/api/categories').send({ name: 'Noise' }).expect(403);
    const citizen = await signIn('citizen@example.com');
    await citizen.get('/api/stats').expect(403);
  });

  it('manages categories and reports totals', async () => {
    const admin = await signIn('admin@example.com');
    await admin.post('/api/categories').send({ name: 'Noise' }).expect(201);
    await admin.post('/api/categories').send({ name: 'Noise' }).expect(409);
    await admin.patch('/api/categories/1').send({ active: false }).expect(200);
    const citizen = await signIn('citizen@example.com');
    await citizen.post('/api/requests').field(draft).expect(400);
    const stats = await admin.get('/api/stats').expect(200);
    expect(stats.body.byStatus).toContainEqual({ status: 'new', count: 11 });
  });
});
