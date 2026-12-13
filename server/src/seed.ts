import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { createPool, migrate, type Db } from './db.js';

export const DEMO_PASSWORD = 'demo-password';

/** Synthetic demo data. Does nothing if users already exist. */
export async function seed(db: Db): Promise<void> {
  const existing = await db.query('SELECT 1 FROM users LIMIT 1');
  if (existing.rowCount) return;
  const password = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userId = async (email: string, name: string, role: string) =>
    (
      await db.query('INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id', [
        email,
        name,
        password,
        role,
      ])
    ).rows[0].id as number;

  const citizen = await userId('citizen@example.com', 'Aigerim Citizen', 'citizen');
  const staff = await userId('staff@example.com', 'Daniyar Staff', 'staff');
  await userId('admin@example.com', 'City Admin', 'admin');

  const categories = ['Road damage', 'Street lighting', 'Waste collection', 'Water and drainage', 'Parks and trees'];
  const ids: number[] = [];
  for (const name of categories) {
    ids.push((await db.query('INSERT INTO categories (name) VALUES ($1) RETURNING id', [name])).rows[0].id);
  }

  const samples: [string, string, string, number, string][] = [
    ['Deep pothole in the right lane', 'Abai Ave 52', 'Almaly', 0, 'new'],
    ['Three street lamps are dark', 'Satpayev St 30', 'Bostandyk', 1, 'in_progress'],
    ['Overflowing containers for a week', 'Zhandosov St 140', 'Auezov', 2, 'new'],
    ['Storm drain is blocked', 'Dostyk Ave 210', 'Medeu', 3, 'resolved'],
    ['Broken branch hangs over the sidewalk', 'Seifullin Ave 410', 'Turksib', 4, 'new'],
    ['Manhole cover is missing', 'Tole Bi St 285', 'Alatau', 0, 'in_progress'],
  ];
  for (const [index, [title, address, district, category, status]] of samples.entries()) {
    const assignee = status === 'new' ? null : staff;
    const { rows } = await db.query(
      `INSERT INTO requests (title, description, address, district, category_id, author_id, assignee_id, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() - make_interval(hours => $9)) RETURNING id`,
      [
        title,
        `${title}. Noticed near ${address}, please check.`,
        address,
        district,
        ids[category],
        citizen,
        assignee,
        status,
        (samples.length - index) * 7,
      ],
    );
    await db.query(`INSERT INTO status_events (request_id, actor_id, to_status) VALUES ($1,$2,$3)`, [
      rows[0].id,
      assignee ?? citizen,
      status,
    ]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = createPool(process.env.DATABASE_URL!);
  await migrate(db);
  await seed(db);
  await db.end();
}
