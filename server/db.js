import pg from 'pg';

const { Pool } = pg;

// One connection pool for the whole app. DATABASE_URL comes from .env locally
// and from the project's environment variables on Vercel.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost') ? false : { rejectUnauthorized: false },
  max: 4,
});

export function query(text, params) {
  return pool.query(text, params);
}
