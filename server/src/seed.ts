import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import type { PoolClient } from 'pg';
import { createPool, migrate, transaction, type Db } from './db.js';

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo-pass-2026';

type Status = 'new' | 'in_progress' | 'resolved' | 'rejected';
const CATEGORIES = ['Road damage', 'Street lighting', 'Waste collection', 'Water and drainage', 'Parks and trees'];
const [ROAD, LIGHT, WASTE, WATER, PARK] = [0, 1, 2, 3, 4];

/** Real public places in Almaty. The problems themselves and all people are invented. */
const SAMPLES: [title: string, address: string, district: string, category: number, status: Status, detail: string][] =
  [
    [
      'Deep pothole in the right lane',
      'Abai Ave and Dostyk Ave junction',
      'Medeu',
      ROAD,
      'new',
      'Cars swerve into the next lane to avoid it.',
    ],
    [
      'Three street lamps are dark',
      'Satpayev St and Gagarin Ave junction',
      'Bostandyk',
      LIGHT,
      'in_progress',
      'The crossing is not visible after 18:00.',
    ],
    [
      'Containers have overflowed for a week',
      'Green Bazaar, Zhibek Zholy St 53',
      'Medeu',
      WASTE,
      'new',
      'Bags are piling up next to the back entrance.',
    ],
    [
      'Storm drain is blocked',
      'Dostyk Ave and Al-Farabi Ave junction',
      'Medeu',
      WATER,
      'resolved',
      'Water covers the bus stop after any rain.',
    ],
    [
      'Broken branch hangs over the path',
      'Panfilov Park, Gogol St side',
      'Medeu',
      PARK,
      'resolved',
      'It is above the benches near the playground.',
    ],
    [
      'Manhole cover is missing',
      'Tole Bi St and Momyshuly St junction',
      'Auezov',
      ROAD,
      'in_progress',
      'The open hole is in the middle of the sidewalk.',
    ],
    [
      'Paving tiles are loose',
      'Arbat, Zhibek Zholy pedestrian street',
      'Almaly',
      ROAD,
      'new',
      'People trip on the raised tiles near the fountain.',
    ],
    [
      'Traffic island lamp is knocked over',
      'Abylai Khan Ave and Tole Bi St junction',
      'Almaly',
      LIGHT,
      'resolved',
      'The pole is lying on the island.',
    ],
    [
      'Litter bins are not emptied',
      'Central Park of Culture, Gogol St 1',
      'Medeu',
      WASTE,
      'resolved',
      'All bins along the main alley are full.',
    ],
    [
      'Water main is leaking',
      'Zhandosov St and Altynsarin Ave junction',
      'Auezov',
      WATER,
      'in_progress',
      'A steady stream runs along the curb and freezes at night.',
    ],
    [
      'Dry tree is leaning',
      'Sairan reservoir embankment',
      'Auezov',
      PARK,
      'new',
      'The trunk leans towards the walking path.',
    ],
    [
      'Road markings are worn off',
      'Raiymbek Ave near Sayakhat bus station',
      'Zhetysu',
      ROAD,
      'new',
      'Lanes cannot be told apart in the evening.',
    ],
    [
      'Underpass lights are off',
      'Seifullin Ave and Raiymbek Ave underpass',
      'Zhetysu',
      LIGHT,
      'in_progress',
      'The stairs are completely dark.',
    ],
    [
      'Construction waste dumped on the roadside',
      'Monke Bi St',
      'Alatau',
      WASTE,
      'new',
      'Broken concrete and boards block part of the road.',
    ],
    ['Irrigation ditch is clogged', 'Shalyapin St', 'Nauryzbai', WATER, 'new', 'The ditch overflows into the yards.'],
    [
      'Sidewalk has sunk',
      'Seifullin Ave near the Turksib market',
      'Turksib',
      ROAD,
      'resolved',
      'A hollow collects water and ice.',
    ],
    [
      'Playground swing is broken',
      'First President Park, Al-Farabi Ave',
      'Bostandyk',
      PARK,
      'rejected',
      'One chain has come off the swing.',
    ],
    [
      'Lamp flickers all night',
      'Timiryazev St 42, Atakent grounds',
      'Bostandyk',
      LIGHT,
      'resolved',
      'It has been flickering for several days.',
    ],
    [
      'Speed bump is torn off',
      'Al-Farabi Ave 71, university campus entrance',
      'Bostandyk',
      ROAD,
      'new',
      'Bolts stick out of the asphalt.',
    ],
    [
      'Bus stop is covered in litter',
      'Airport road, Maylin St',
      'Turksib',
      WASTE,
      'in_progress',
      'There is no bin at the stop.',
    ],
    ['Fountain basin is cracked', 'Republic Square', 'Bostandyk', WATER, 'new', 'Water seeps onto the paving.'],
    [
      'Fence around the flower bed is bent',
      'Astana Square, Tole Bi St',
      'Almaly',
      PARK,
      'new',
      'Sharp edges face the sidewalk.',
    ],
    [
      'Pedestrian crossing sign is missing',
      'Rozybakiev St and Abai Ave junction',
      'Almaly',
      ROAD,
      'resolved',
      'Only the empty post is left.',
    ],
    [
      'Street is unlit for a whole block',
      'Ryskulov Ave near Kuldzha road',
      'Turksib',
      LIGHT,
      'new',
      'No lamp works between the two junctions.',
    ],
  ];

const REPLY: Record<Status, string> = {
  new: '',
  in_progress: 'A crew has been informed and will visit the site.',
  resolved: 'The work is finished. Please reopen the request if the problem returns.',
  rejected: 'This equipment belongs to a private contractor, we have forwarded your report to them.',
};

/**
 * Adds demo accounts, categories and complaints to a database that has no users yet.
 */
export async function seed(pool: Db): Promise<void> {
  await transaction(pool, insertDemoData);
}

async function insertDemoData(db: PoolClient): Promise<void> {
  // Demo accounts have a public password, so they never join a database that already has people.
  if ((await db.query('SELECT 1 FROM users LIMIT 1')).rowCount) return;
  const password = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userId = async (email: string, name: string, role: string): Promise<number> => {
    await db.query(
      'INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING',
      [email, name, password, role],
    );
    return (await db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  };

  const citizens = [
    await userId('citizen@example.com', 'Aigerim Citizen', 'citizen'),
    await userId('resident@example.com', 'Marat Resident', 'citizen'),
  ];
  const staff = [
    await userId('staff@example.com', 'Daniyar Staff', 'staff'),
    await userId('engineer@example.com', 'Saule Engineer', 'staff'),
  ];
  await userId('admin@example.com', 'City Admin', 'admin');

  const ids: number[] = [];
  for (const name of CATEGORIES) {
    await db.query('INSERT INTO categories (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name]);
    ids.push((await db.query('SELECT id FROM categories WHERE name = $1', [name])).rows[0].id);
  }

  const hour = 3_600_000;
  for (const [index, [title, address, district, category, status, detail]] of SAMPLES.entries()) {
    const created = Date.now() - (SAMPLES.length - index) * 9 * hour;
    const author = citizens[index % citizens.length]!;
    const worker = status === 'new' ? null : staff[index % staff.length]!;
    const steps: [from: Status | null, to: Status, actor: number, at: number][] = [[null, 'new', author, created]];
    if (status === 'rejected') steps.push(['new', 'rejected', worker!, created + 2 * hour]);
    if (status === 'in_progress' || status === 'resolved')
      steps.push(['new', 'in_progress', worker!, created + 2 * hour]);
    if (status === 'resolved') steps.push(['in_progress', 'resolved', worker!, created + (4 + (index % 4)) * hour]);
    const updated = steps.at(-1)![3];

    const { rows } = await db.query(
      `INSERT INTO requests
         (title, description, address, district, category_id, author_id, assignee_id, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [title, detail, address, district, ids[category], author, worker, status, new Date(created), new Date(updated)],
    );
    for (const [from, to, actor, at] of steps) {
      await db.query(
        'INSERT INTO status_events (request_id, actor_id, from_status, to_status, created_at) VALUES ($1,$2,$3,$4,$5)',
        [rows[0].id, actor, from, to, new Date(at)],
      );
    }
    if (worker) {
      await db.query('INSERT INTO comments (request_id, author_id, body, created_at) VALUES ($1,$2,$3,$4)', [
        rows[0].id,
        worker,
        REPLY[status],
        new Date(updated),
      ]);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = createPool(process.env.DATABASE_URL!);
  await migrate(db);
  await seed(db);
  await db.end();
}
