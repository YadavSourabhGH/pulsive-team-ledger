// One-off: turns the earlier role/level permissions into plain on-off switches
// and gives each person their own tasks. Safe to run twice.
import { query, pool } from './db.js';

const FULL = {
  add: true, edit: true, complete: true, delete: true,
  managePeople: true, managePrivileges: true, viewActivity: true,
};

const LIMITED = {
  add: true, edit: true, complete: true, delete: false,
  managePeople: false, managePrivileges: false, viewActivity: false,
};

const people = await query('SELECT id, name, email, permissions FROM users ORDER BY id');

for (const person of people.rows) {
  const old = person.permissions || {};
  const level = (value) => value === 'any' || value === 'own' || value === true;
  const next = {
    add: Boolean(old.add),
    edit: level(old.edit),
    complete: level(old.complete),
    delete: level(old.delete),
    managePeople: Boolean(old.managePeople),
    managePrivileges: Boolean(old.managePrivileges),
    viewActivity: Boolean(old.viewActivity),
  };
  // The demo pair keeps a clear difference even if the old values were missing.
  const fallback = person.email === 'aarav@pulsive.app' ? FULL : LIMITED;
  const chosen = Object.values(next).some(Boolean) ? next : fallback;
  await query('UPDATE users SET permissions = $1 WHERE id = $2', [JSON.stringify(chosen), person.id]);
  console.log(person.name, JSON.stringify(chosen));
}

const todoCount = await query('SELECT COUNT(*)::int AS total FROM todos');
if (todoCount.rows[0].total === 0) {
  console.log('no tasks to re-seed');
} else {
  // Tasks already carry an owner; the assignee column is no longer used.
  await query('UPDATE todos SET assigned_to = NULL WHERE assigned_to IS NOT NULL');
  console.log('cleared assignees');
}

await pool.end();
