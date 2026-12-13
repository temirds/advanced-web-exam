/**
 * p95 latency of the request list, before and after the indexes from 002_indexes.sql.
 * It WIPES the database it is pointed at, so it only reads BENCH_DATABASE_URL.
 */
import type { AddressInfo } from 'node:net';
import { createApp } from './app.js';
import { createPool, migrate } from './db.js';
import { SELECT } from './requests.js';
import { DEMO_PASSWORD, seed } from './seed.js';

const url = process.env.BENCH_DATABASE_URL;
if (!url) throw new Error('Set BENCH_DATABASE_URL to a throwaway database');
const ROWS = 100_000;
const RUNS = 200;

const db = createPool(url);
await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
await migrate(db, (file) => file.startsWith('001'));
await seed(db);
// 500 residents, 8 districts and ordinary words, so that filters and search match realistic shares of rows.
await db.query(
  `INSERT INTO users (email, name, password_hash)
   SELECT 'load' || n || '@example.com', 'Load user', password_hash FROM generate_series(1, 500) n,
          (SELECT password_hash FROM users WHERE email = 'citizen@example.com') p`,
);
await db.query(
  `INSERT INTO requests (title, description, address, district, category_id, author_id, status, created_at)
   SELECT (ARRAY['Pothole','Broken lamp','Full container','Leaking pipe','Fallen branch'])[1 + n % 5] || ' ' || substr(md5(n::text), 1, 8),
          'Synthetic row used for load measurements',
          (ARRAY['Abai Ave','Dostyk Ave','Tole Bi St','Satpayev St','Seifullin Ave'])[1 + (n / 5) % 5] || ' ' || (n % 300),
          (ARRAY['Almaly','Alatau','Auezov','Bostandyk','Medeu','Nauryzbai','Turksib','Zhetysu'])[1 + (n / 7) % 8],
          1 + n % 5,
          CASE WHEN n % 1000 = 0 THEN (SELECT id FROM users WHERE email = 'citizen@example.com')
               ELSE (SELECT min(id) FROM users WHERE email LIKE 'load%') + n % 500 END,
          (ARRAY['new','in_progress','resolved','rejected'])[1 + (n / 3) % 4], now() - make_interval(mins => n)
   FROM generate_series(1, $1) n`,
  [ROWS],
);

const server = createApp(db).listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
async function signIn(email: string) {
  const response = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: DEMO_PASSWORD }),
  });
  return response.headers.get('set-cookie')!.split(';')[0]!;
}
const staff = await signIn('staff@example.com');
const citizen = await signIn('citizen@example.com');

const scenarios: [name: string, path: string, cookie: string][] = [
  ['staff, newest page', '/requests', staff],
  ['staff, status filter', '/requests?status=new', staff],
  ['staff, district filter', '/requests?district=Medeu', staff],
  ['staff, search for a common word', '/requests?q=pothole', staff],
  ['staff, search for a rare string', '/requests?q=c4ca4238', staff],
  ['citizen, own requests', '/requests', citizen],
];

async function time(path: string, cookie: string) {
  const start = performance.now();
  const response = await fetch(base + path, { headers: { cookie } });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  await response.arrayBuffer();
  return performance.now() - start;
}

function report(label: string, name: string, times: number[]) {
  times.sort((x, y) => x - y);
  const at = (q: number) => times[Math.ceil(q * times.length) - 1]!.toFixed(1);
  console.log(`${label} | ${name} | p50 ${at(0.5)} ms | p95 ${at(0.95)} ms`);
}

async function measure(label: string) {
  await db.query('ANALYZE');
  for (const [name, path, cookie] of scenarios) {
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) times.push(await time(path, cookie));
    report(label, name, times);
  }
  // Twenty clients at once on the most common page.
  const times: number[] = [];
  const started = performance.now();
  await Promise.all(
    Array.from({ length: 20 }, async () => {
      for (let i = 0; i < RUNS / 20; i++) times.push(await time('/requests', staff));
    }),
  );
  report(label, 'staff, newest page, 20 at once', times);
  console.log(`${label} | throughput ${(RUNS / ((performance.now() - started) / 1000)).toFixed(0)} requests/s`);
  for (const [name, sql] of [
    ['newest page', `${SELECT} ORDER BY r.created_at DESC, r.id DESC LIMIT 20`],
    ['count of all', 'SELECT count(*)::int FROM requests r'],
    [
      'search',
      `${SELECT} WHERE (r.title || ' ' || r.address) ILIKE '%c4ca4238%' ORDER BY r.created_at DESC, r.id DESC LIMIT 20`,
    ],
  ] as const) {
    const plan = await db.query(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`);
    console.log(`--- plan, ${label}, ${name}\n` + plan.rows.map((r) => r['QUERY PLAN']).join('\n'));
  }
}

await measure('without indexes');
await migrate(db);
await measure('with indexes');
server.close();
await db.end();
