import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export type Db = pg.Pool;

export function createPool(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString });
  // Without a listener, a database restart would crash the process through an idle connection.
  pool.on('error', (error) => console.error('Idle database connection lost:', error.message));
  return pool;
}

const migrationsDir = new URL('../migrations/', import.meta.url);

/** Applies SQL files that have not run yet, each in its own transaction. */
export async function migrate(db: Db, only?: (file: string) => boolean): Promise<void> {
  const client = await db.connect();
  try {
    // Lock so two app instances starting together do not both migrate.
    await client.query('SELECT pg_advisory_lock(1)');
    await client.query('CREATE TABLE IF NOT EXISTS migrations (file TEXT PRIMARY KEY)');
    const done = new Set((await client.query('SELECT file FROM migrations')).rows.map((r) => r.file));
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file) || (only && !only(file))) continue;
      await client.query('BEGIN');
      try {
        await client.query(await readFile(new URL(file, migrationsDir), 'utf8'));
        await client.query('INSERT INTO migrations (file) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(1)');
    client.release();
  }
}

export async function transaction<T>(db: Db, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
