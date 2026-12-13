import { createApp } from './app.js';
import { createPool, migrate } from './db.js';
import { seed } from './seed.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set (see .env.example)');

const db = createPool(databaseUrl);
await migrate(db);
if (process.env.SEED_DEMO === 'true') await seed(db);

const app = createApp(db, {
  secureCookie: process.env.COOKIE_SECURE === 'true',
  idleSeconds: Number(process.env.SESSION_IDLE_SECONDS ?? 60),
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
});
const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, () => console.log(`Listening on http://localhost:${port}`));

process.on('SIGTERM', () => {
  app.hub.close();
  server.close(() => void db.end());
});
