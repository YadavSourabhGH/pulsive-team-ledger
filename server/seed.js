// Creates the tables and, on an empty database, the two demo accounts and a
// handful of tasks. Safe to run more than once.
import { query, pool } from './db.js';
import { hashPassword, makeSalt } from './auth.js';

const TABLES = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS todos (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  priority TEXT NOT NULL DEFAULT 'normal',
  due_date DATE,
  created_by INTEGER NOT NULL REFERENCES users(id),
  assigned_to INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS activity (
  id SERIAL PRIMARY KEY,
  actor_id INTEGER,
  actor_name TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

// Aarav holds every switch. Neha holds the everyday ones: she can add work and
// look after her own, and nothing more.
const FULL = {
  add: true,
  editOwn: true,
  editAny: true,
  deleteOwn: true,
  deleteAny: true,
  assign: true,
  complete: true,
  viewActivity: true,
  admin: true,
};

// Neha gets the everyday switches only: add work, and look after her own.
const LIMITED = {
  add: true,
  editOwn: true,
  editAny: false,
  deleteOwn: false,
  deleteAny: false,
  assign: false,
  complete: false,
  viewActivity: false,
  admin: false,
};

const PEOPLE = [
  { name: 'Aarav Menon', email: 'aarav@pulsive.app', password: 'admin-2026', permissions: FULL },
  { name: 'Neha Kulkarni', email: 'neha@pulsive.app', password: 'member-2026', permissions: LIMITED },
];

// Each task belongs to one person. Nobody else can see it.
const TASKS = [
  ['Ship webhook retry queue for CRM events', 'aarav@pulsive.app', 'high', 1, 'Dead-letter after five attempts, surface failures in the inbox view.'],
  ['Review the Q1 pricing page copy with the founders', 'aarav@pulsive.app', 'normal', 2, ''],
  ['Audit permissions before the demo', 'aarav@pulsive.app', 'high', 0, 'Sign in as each account and walk the flows.'],
  ['Draft onboarding email sequence (five mails)', 'aarav@pulsive.app', 'normal', 5, ''],
  ['Rewrite lead-import parser to handle multi-sheet XLSX', 'neha@pulsive.app', 'high', 3, 'Three customer files failed last week.'],
  ['Pick a colour system for the mobile app', 'neha@pulsive.app', 'low', 6, ''],
];

async function main() {
  await query(TABLES);

  const count = await query('SELECT COUNT(*)::int AS total FROM users');
  if (count.rows[0].total > 0) {
    console.log('Workspace already has people in it, leaving it alone.');
    await pool.end();
    return;
  }

  const ids = {};
  for (const person of PEOPLE) {
    const salt = makeSalt();
    const inserted = await query(
      `INSERT INTO users (name, email, password_hash, password_salt, permissions)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [person.name, person.email, hashPassword(person.password, salt), salt, JSON.stringify(person.permissions)],
    );
    ids[person.email] = inserted.rows[0].id;
  }

  for (const [title, owner, priority, dueInDays, notes] of TASKS) {
    await query(
      `INSERT INTO todos (title, notes, priority, due_date, created_by)
       VALUES ($1, $2, $3, CURRENT_DATE + $4::int, $5)`,
      [title, notes, priority, dueInDays, ids[owner]],
    );
  }

  await query(
    `INSERT INTO activity (actor_name, action, target, detail)
     VALUES ('system', 'workspace.seeded', 'workspace', 'Two accounts and six tasks, each on its owner's list')`,
  );

  console.log('Seeded two accounts and six tasks.');
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
