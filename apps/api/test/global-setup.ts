/** Rebuilds the test database once before the suite runs. */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://postgres:postgres@localhost:5432/eventana_test';

export async function setup() {
  // audit 11 Dec: this DROPS the database. Refuse anything that is not a local *_test database,
  // so a pasted production URL can never be wiped (TEST_DB_CONFIRM=1 overrides for a remote test DB).
  const url = new URL(process.env.DATABASE_URL!);
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
  if (!/_test$/.test(url.pathname.replace(/^\//, '')) || (!local && process.env.TEST_DB_CONFIRM !== '1')) {
    throw new Error(`refusing to drop a non-test database (${url.hostname}${url.pathname})`);
  }
  const { migrate } = await import('../src/db/migrate.js');
  const { seed } = await import('../src/db/seed.js');
  const { closePool } = await import('../src/db/pool.js');
  await migrate({ drop: true });
  await seed();
  await closePool();
}
