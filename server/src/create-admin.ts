/**
 * Creates the first administrator of a real installation:
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... node server/dist/create-admin.js
 */
import bcrypt from 'bcryptjs';
import { createPool, migrate } from './db.js';
import { passwordProblems } from './policy.js';

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!email || !password || !process.env.DATABASE_URL) {
  throw new Error('Set DATABASE_URL, ADMIN_EMAIL and ADMIN_PASSWORD');
}
const problems = passwordProblems(password, email);
if (problems.length) throw new Error(`The password needs: ${problems.join(', ')}`);

const db = createPool(process.env.DATABASE_URL);
await migrate(db);
const { rowCount } = await db.query(
  `INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Administrator', $2, 'admin')
   ON CONFLICT (email) DO NOTHING`,
  [email, await bcrypt.hash(password, 10)],
);
await db.end();
if (!rowCount) throw new Error('This email is already registered');
console.log('Administrator created');
