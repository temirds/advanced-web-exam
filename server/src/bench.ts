/**
 * p95 latency of the request list, before and after the indexes from 002_indexes.sql.
 * It WIPES the database it is pointed at, so it only reads BENCH_DATABASE_URL.
 */
import type { AddressInfo } from 'node:net';
import { createApp } from './app.js';
import { createPool, migrate } from './db.js';
import { DEMO_PASSWORD, seed } from './seed.js';

const url = process.env.BENCH_DATABASE_URL;
if (!url) throw new Error('Set BENCH_DATABASE_URL to a throwaway database');
const ROWS = 100_000;
const RUNS = 200;

const db = createPool(url);
await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
await migrate(db, (file) => file.startsWith('001'));
await seed(db);
await db.query(
  `INSERT INTO requests (title, description, address, district, category_id, author_id, status, created_at)
   SELECT 'Reported problem ' || md5(n::text), 'Synthetic row used for load measurements',
          'Street ' || (n % 500) || ', house ' || (n % 200), 'Medeu', 1 + n % 5, 1,
          (ARRAY['new','in_progress','resolved','rejected'])[1 + n % 4], now() - make_interval(mins => n)
   FROM generate_series(1, $1) n`,
  [ROWS],
);

const server = createApp(db).listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
const login = await fetch(`${base}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'staff@example.com', password: DEMO_PASSWORD }),
});
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;

const scenarios = {
  'newest page': '/requests',
  'filter by status': '/requests?status=new',
  'text search': '/requests?q=c4ca4238',
};

async function measure(label: string) {
  await db.query('ANALYZE');
  for (const [name, path] of Object.entries(scenarios)) {
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const start = performance.now();
      const response = await fetch(base + path, { headers: { cookie } });
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      await response.arrayBuffer();
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const at = (q: number) => times[Math.ceil(q * RUNS) - 1]!.toFixed(1);
    console.log(`${label} | ${name} | p50 ${at(0.5)} ms | p95 ${at(0.95)} ms`);
  }
}

await measure('without indexes');
await migrate(db);
await measure('with indexes');
server.close();
await db.end();
