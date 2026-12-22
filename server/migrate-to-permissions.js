// One-off: replaces the old two-role column with a per-person permission set.
// Safe to run twice.
import { query, pool } from './db.js';

const FULL = {
  add: true, edit: 'any', complete: 'any', delete: 'any',
  assign: true, managePeople: true, managePrivileges: true, viewActivity: true,
};

const LIMITED = {
  add: true, edit: 'own', complete: 'own', delete: 'none',
  assign: false, managePeople: false, managePrivileges: false, viewActivity: false,
};

const columns = await query(
  `SELECT column_name FROM information_schema.columns
    WHERE table_name = 'users' AND column_name IN ('role', 'permissions')`,
);
const names = columns.rows.map((row) => row.column_name);

if (!names.includes('permissions')) {
  await query("ALTER TABLE users ADD COLUMN permissions JSONB NOT NULL DEFAULT '{}'::jsonb");
  console.log('added permissions column');
}

if (names.includes('role')) {
  await query('UPDATE users SET permissions = $1 WHERE role = $2 AND permissions = $3', [
    JSON.stringify(FULL), 'admin', '{}',
  ]);
  await query('UPDATE users SET permissions = $1 WHERE role = $2 AND permissions = $3', [
    JSON.stringify(LIMITED), 'member', '{}',
  ]);
  await query('ALTER TABLE users DROP COLUMN role');
  console.log('backfilled from role and dropped it');
}

const people = await query('SELECT name, permissions FROM users ORDER BY id');
for (const person of people.rows) console.log(person.name, JSON.stringify(person.permissions));

await pool.end();
