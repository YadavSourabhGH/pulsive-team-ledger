import express from 'express';
import { query } from './db.js';
import {
  currentUser,
  endSession,
  hashPassword,
  makeSalt,
  passwordMatches,
  startSession,
} from './auth.js';

const app = express();
app.use(express.json());

// ---------- helpers ----------

// Everything the page needs in one request: who you are, the shared list,
// the people, and (admins only) the activity log.
async function loadWorkspace(me) {
  const todos = await query(
    `SELECT t.id, t.title, t.notes, t.status, t.priority, to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
            t.created_by, t.assigned_to, t.created_at, t.completed_at,
            creator.name AS created_by_name, assignee.name AS assigned_to_name
       FROM todos t
       LEFT JOIN users creator ON creator.id = t.created_by
       LEFT JOIN users assignee ON assignee.id = t.assigned_to
      ORDER BY CASE t.status WHEN 'open' THEN 0 ELSE 1 END,
               CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
               COALESCE(t.due_date, DATE '9999-12-31') ASC,
               t.created_at ASC`,
  );

  const members = await query(
    `SELECT u.id, u.name, u.email, u.role, u.active,
            (SELECT COUNT(*) FROM todos t WHERE t.assigned_to = u.id AND t.status = 'open') AS open_count
       FROM users u
      ORDER BY CASE u.role WHEN 'admin' THEN 0 ELSE 1 END, u.name ASC`,
  );

  const isAdmin = me.role === 'admin';

  let activity = null;
  if (isAdmin) {
    const rows = await query(
      `SELECT id, actor_name, action, target, detail, created_at
         FROM activity ORDER BY id DESC LIMIT 14`,
    );
    activity = rows.rows;
  }

  return {
    me,
    todos: todos.rows,
    // Members see the roster but not each other's email addresses.
    members: members.rows.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      active: member.active,
      open_count: Number(member.open_count),
      email: isAdmin ? member.email : undefined,
    })),
    activity,
    capabilities: {
      canManageUsers: isAdmin,
      canAssign: isAdmin,
      canDeleteAny: isAdmin,
      canReadActivity: isAdmin,
    },
  };
}

async function log(actor, action, target, detail) {
  await query(
    `INSERT INTO activity (actor_id, actor_name, action, target, detail)
     VALUES ($1, $2, $3, $4, $5)`,
    [actor?.id ?? null, actor?.name ?? 'system', action, target, detail],
  );
}

// ---------- auth ----------

app.post('/api/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });

  const found = await query('SELECT * FROM users WHERE email = $1', [email]);
  const user = found.rows[0];
  if (!user) return res.status(401).json({ error: 'Those details do not match an account.' });
  if (!user.active) return res.status(403).json({ error: 'An admin has paused this account.' });
  if (!passwordMatches(password, user)) {
    return res.status(401).json({ error: 'Those details do not match an account.' });
  }

  await startSession(res, user.id);
  res.json({ me: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.post('/api/logout', async (req, res) => {
  await endSession(req, res);
  res.json({ ok: true });
});

app.get('/api/me', async (req, res) => {
  const me = await currentUser(req);
  res.json({ me });
});

// ---------- the shared list ----------

app.get('/api/board', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });
  res.json(await loadWorkspace(me));
});

app.post('/api/tasks', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });

  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'A task needs a title.' });
  if (title.length > 200) return res.status(400).json({ error: 'Keep the title under 200 characters.' });

  // Only an admin can put work straight onto someone else's plate.
  const assignedTo = me.role === 'admin' && req.body?.assigned_to ? req.body.assigned_to : null;

  await query(
    `INSERT INTO todos (title, created_by, assigned_to, priority)
     VALUES ($1, $2, $3, $4)`,
    [title, me.id, assignedTo, ['high', 'normal', 'low'].includes(req.body?.priority) ? req.body.priority : 'normal'],
  );

  await log(me, 'todo.created', title, assignedTo ? 'assigned on creation' : null);
  res.json(await loadWorkspace(me));
});

app.post('/api/tasks-update', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });

  const found = await query('SELECT * FROM todos WHERE id = $1', [req.body?.id]);
  const todo = found.rows[0];
  if (!todo) return res.status(404).json({ error: 'That task no longer exists.' });

  // The privilege check: admins act on any task, members only on their own
  // or on work assigned to them.
  const isAdmin = me.role === 'admin';
  const ownsIt = todo.created_by === me.id || todo.assigned_to === me.id;
  if (!isAdmin && !ownsIt) {
    return res.status(403).json({ error: 'This task belongs to someone else. Only an admin can change it.' });
  }
  if ('assigned_to' in req.body && !isAdmin) {
    return res.status(403).json({ error: 'Only admins can assign work to other people.' });
  }

  const updates = [];
  const values = [];
  const changes = [];

  function set(column, value, label) {
    values.push(value);
    updates.push(`${column} = $${values.length}`);
    changes.push(label);
  }

  if (typeof req.body?.title === 'string' && req.body.title.trim()) set('title', req.body.title.trim().slice(0, 200), 'title');
  if (typeof req.body?.notes === 'string') set('notes', req.body.notes, 'notes');
  if (['high', 'normal', 'low'].includes(req.body?.priority)) set('priority', req.body.priority, 'priority');
  if ('due_date' in req.body) set('due_date', req.body.due_date || null, 'due date');
  if ('assigned_to' in req.body) set('assigned_to', req.body.assigned_to || null, 'assignee');

  if (req.body?.status === 'done') {
    set('status', 'done', 'completed');
    set('completed_at', new Date(), 'completed');
  } else if (req.body?.status === 'open') {
    set('status', 'open', 'reopened');
    set('completed_at', null, 'reopened');
  }

  if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update.' });

  values.push(todo.id);
  await query(`UPDATE todos SET ${updates.join(', ')} WHERE id = $${values.length}`, values);

  const action = changes.includes('completed')
    ? 'todo.completed'
    : changes.includes('reopened')
      ? 'todo.reopened'
      : 'todo.updated';
  await log(me, action, todo.title, [...new Set(changes)].join(', '));

  res.json(await loadWorkspace(me));
});

app.post('/api/tasks-delete', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });

  const found = await query('SELECT * FROM todos WHERE id = $1', [req.body?.id]);
  const todo = found.rows[0];
  if (!todo) return res.status(404).json({ error: 'That task no longer exists.' });

  const ownsIt = todo.created_by === me.id || todo.assigned_to === me.id;
  if (me.role !== 'admin' && !ownsIt) {
    return res.status(403).json({ error: 'Only an admin can delete someone else\u2019s task.' });
  }

  await query('DELETE FROM todos WHERE id = $1', [todo.id]);
  await log(me, 'todo.deleted', todo.title, me.role === 'admin' ? 'deleted by admin' : 'deleted by owner');
  res.json(await loadWorkspace(me));
});

// ---------- people and privileges (admins only) ----------

app.post('/api/people', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });
  if (me.role !== 'admin') return res.status(403).json({ error: 'Only admins can add people.' });

  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const role = req.body?.role === 'admin' ? 'admin' : 'member';

  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and a starting password are all required.' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'That email does not look right.' });
  if (password.length < 8) return res.status(400).json({ error: 'Give them a starting password of at least 8 characters.' });

  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rowCount > 0) return res.status(409).json({ error: 'Someone already uses that email.' });

  const salt = makeSalt();
  await query(
    `INSERT INTO users (name, email, password_hash, password_salt, role)
     VALUES ($1, $2, $3, $4, $5)`,
    [name, email, hashPassword(password, salt), salt, role],
  );

  await log(me, 'user.added', name, `${email} as ${role}`);
  res.json(await loadWorkspace(me));
});

app.post('/api/people-update', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });
  if (me.role !== 'admin') return res.status(403).json({ error: 'Only admins can change access.' });

  const found = await query('SELECT * FROM users WHERE id = $1', [req.body?.id]);
  const person = found.rows[0];
  if (!person) return res.status(404).json({ error: 'That person is not in the workspace.' });

  const updates = [];
  const values = [];
  const changes = [];

  function set(column, value, label) {
    values.push(value);
    updates.push(`${column} = $${values.length}`);
    changes.push(label);
  }

  if (req.body?.role === 'admin' || req.body?.role === 'member') {
    if (person.id === me.id && req.body.role !== 'admin') {
      return res.status(400).json({ error: 'You cannot drop your own admin access. Ask another admin.' });
    }
    set('role', req.body.role, `role ${person.role} to ${req.body.role}`);
  }
  if (typeof req.body?.active === 'boolean') {
    if (person.id === me.id && !req.body.active) {
      return res.status(400).json({ error: 'You cannot pause your own account.' });
    }
    set('active', req.body.active, req.body.active ? 'reactivated' : 'paused');
    if (!req.body.active) await query('DELETE FROM sessions WHERE user_id = $1', [person.id]);
  }
  if (typeof req.body?.name === 'string' && req.body.name.trim()) set('name', req.body.name.trim(), 'renamed');

  if (updates.length === 0) return res.status(400).json({ error: 'Nothing to change.' });

  values.push(person.id);
  await query(`UPDATE users SET ${updates.join(', ')} WHERE id = $${values.length}`, values);
  await log(me, 'user.updated', person.name, changes.join(', '));

  res.json(await loadWorkspace(me));
});

// Anything that is not an API route is handled by the front end.
app.use((req, res) => res.status(404).json({ error: 'Not found.' }));

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ error: 'Something broke on the server.' });
});

export default app;
