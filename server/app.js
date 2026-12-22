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
import { can, canComplete, canDelete, canEdit, normalisePermissions, ownsTask, permissionsOf } from './permissions.js';

const app = express();
app.use(express.json());

// ---------- helpers ----------

// One request returns what the page needs: who you are, the shared list with
// what you personally may do to each task, the people (for whoever manages
// them) and the activity log (for whoever may read it).
async function loadBoard(me) {
  const todoRows = await query(
    `SELECT t.id, t.title, t.notes, t.status, t.priority,
            to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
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

  const todos = todoRows.rows.map((todo) => ({
    ...todo,
    can_edit: canEdit(me, todo),
    can_delete: canDelete(me, todo),
    can_complete: canComplete(me, todo),
  }));

  const permissions = permissionsOf(me);

  let people = null;
  if (permissions.admin) {
    const rows = await query(
      `SELECT id, name, email, active, permissions,
              (SELECT COUNT(*) FROM todos t WHERE t.assigned_to = u.id AND t.status = 'open') AS open_count
         FROM users u ORDER BY name ASC`,
    );
    people = rows.rows.map((person) => ({
      id: person.id,
      name: person.name,
      email: person.email,
      active: person.active,
      open_count: Number(person.open_count),
      permissions: permissionsOf(person),
    }));
  }

  let activity = null;
  if (permissions.viewActivity) {
    const rows = await query(
      `SELECT id, actor_name, action, target, detail, created_at
         FROM activity ORDER BY id DESC LIMIT 18`,
    );
    activity = rows.rows;
  }

  return {
    me: { id: me.id, name: me.name, email: me.email, permissions },
    todos,
    people,
    activity,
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
  if (!user) return res.status(401).json({ error: 'No account uses that email.' });
  if (!user.active) return res.status(403).json({ error: 'This account has been paused.' });
  if (!passwordMatches(password, user)) {
    return res.status(401).json({ error: 'That password does not match this account.' });
  }

  await startSession(res, user.id);
  res.json({
    me: { id: user.id, name: user.name, email: user.email, permissions: permissionsOf(user) },
  });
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
  res.json(await loadBoard(me));
});

app.post('/api/tasks', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });
  if (!can(me, 'add')) {
    return res.status(403).json({ error: 'Your account cannot add tasks.' });
  }

  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'A task needs a title.' });
  if (title.length > 200) return res.status(400).json({ error: 'Keep the title under 200 characters.' });

  // Putting work on someone else's plate is its own switch.
  const assignedTo = req.body?.assigned_to && can(me, 'assign') ? req.body.assigned_to : null;

  await query(
    `INSERT INTO todos (title, created_by, assigned_to, priority)
     VALUES ($1, $2, $3, $4)`,
    [title, me.id, assignedTo, ['high', 'normal', 'low'].includes(req.body?.priority) ? req.body.priority : 'normal'],
  );

  await log(me, 'todo.created', title, assignedTo ? 'assigned on creation' : null);
  res.json(await loadBoard(me));
});

app.post('/api/tasks-update', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });

  const found = await query('SELECT * FROM todos WHERE id = $1', [req.body?.id]);
  const todo = found.rows[0];
  if (!todo) return res.status(404).json({ error: 'That task no longer exists.' });

  const body = req.body || {};
  const wantsEdit = ['title', 'notes', 'priority', 'due_date'].some((key) => key in body);
  const wantsComplete = 'status' in body;
  const wantsAssign = 'assigned_to' in body;

  // Each kind of change has its own switch, checked against this task.
  if (wantsEdit && !canEdit(me, todo)) {
    return res.status(403).json({ error: 'Your account cannot edit this task.' });
  }
  if (wantsComplete && !canComplete(me, todo)) {
    return res.status(403).json({ error: 'Your account cannot complete this task.' });
  }
  if (wantsAssign && !can(me, 'assign')) {
    return res.status(403).json({ error: 'Your account cannot assign tasks.' });
  }
  if (!wantsEdit && !wantsComplete && !wantsAssign) {
    return res.status(400).json({ error: 'Nothing to update.' });
  }

  const updates = [];
  const values = [];
  const changes = [];

  function set(column, value, label) {
    values.push(value);
    updates.push(`${column} = $${values.length}`);
    changes.push(label);
  }

  if (typeof body.title === 'string' && body.title.trim()) set('title', body.title.trim().slice(0, 200), 'title');
  if (typeof body.notes === 'string') set('notes', body.notes, 'notes');
  if (['high', 'normal', 'low'].includes(body.priority)) set('priority', body.priority, 'priority');
  if ('due_date' in body) set('due_date', body.due_date || null, 'due date');
  if ('assigned_to' in body) set('assigned_to', body.assigned_to || null, 'assignee');

  if (body.status === 'done') {
    set('status', 'done', 'completed');
    set('completed_at', new Date(), 'completed');
  } else if (body.status === 'open') {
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

  res.json(await loadBoard(me));
});

app.post('/api/tasks-delete', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });

  const found = await query('SELECT * FROM todos WHERE id = $1', [req.body?.id]);
  const todo = found.rows[0];
  if (!todo) return res.status(404).json({ error: 'That task no longer exists.' });

  if (!canDelete(me, todo)) {
    return res.status(403).json({ error: 'Your account cannot delete this task.' });
  }

  await query('DELETE FROM todos WHERE id = $1', [todo.id]);
  await log(me, 'todo.deleted', todo.title, ownsTask(me, todo) ? 'own task' : 'someone else\u2019s task');
  res.json(await loadBoard(me));
});

// ---------- people and privileges ----------

app.post('/api/people', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });
  if (!can(me, 'admin')) {
    return res.status(403).json({ error: 'Your account cannot add people.' });
  }

  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and a starting password are all required.' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'That email does not look right.' });
  if (password.length < 8) return res.status(400).json({ error: 'Give them a starting password of at least 8 characters.' });

  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rowCount > 0) return res.status(409).json({ error: 'Someone already uses that email.' });

  // A new person starts with exactly the switches ticked on the form, and
  // nobody can hand out a switch they do not hold themselves.
  // Only someone holding admin can hand out admin.
  const requested = normalisePermissions(req.body?.permissions, {});
  const permissions = { ...requested };
  if (requested.admin && !can(me, 'admin')) permissions.admin = false;

  const salt = makeSalt();
  await query(
    `INSERT INTO users (name, email, password_hash, password_salt, permissions)
     VALUES ($1, $2, $3, $4, $5)`,
    [name, email, hashPassword(password, salt), salt, JSON.stringify(permissions)],
  );

  await log(me, 'user.added', name, email);
  res.json(await loadBoard(me));
});

app.post('/api/people-update', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });

  const found = await query('SELECT * FROM users WHERE id = $1', [req.body?.id]);
  const person = found.rows[0];
  if (!person) return res.status(404).json({ error: 'That person is not in the workspace.' });

  const body = req.body || {};
  const updates = [];
  const values = [];
  const changes = [];

  function set(column, value, label) {
    values.push(value);
    updates.push(`${column} = $${values.length}`);
    changes.push(label);
  }

  if ('permissions' in body) {
    if (!can(me, 'admin')) {
      return res.status(403).json({ error: 'Your account cannot change privileges.' });
    }
    const next = normalisePermissions(body.permissions, person);
    if (next.admin && !can(me, 'admin')) next.admin = false;
    if (person.id === me.id && !next.admin) {
      return res.status(400).json({ error: 'You cannot remove your own admin switch.' });
    }
    set('permissions', JSON.stringify(next), 'privileges');
  }

  if (typeof body.active === 'boolean') {
    if (!can(me, 'admin')) {
      return res.status(403).json({ error: 'Your account cannot pause accounts.' });
    }
    if (person.id === me.id && !body.active) {
      return res.status(400).json({ error: 'You cannot pause your own account.' });
    }
    set('active', body.active, body.active ? 'reactivated' : 'paused');
    if (!body.active) await query('DELETE FROM sessions WHERE user_id = $1', [person.id]);
  }

  if (typeof body.name === 'string' && body.name.trim()) {
    if (!can(me, 'admin')) {
      return res.status(403).json({ error: 'Your account cannot rename people.' });
    }
    set('name', body.name.trim(), 'renamed');
  }

  if (updates.length === 0) return res.status(400).json({ error: 'Nothing to change.' });

  values.push(person.id);
  await query(`UPDATE users SET ${updates.join(', ')} WHERE id = $${values.length}`, values);
  await log(me, 'user.updated', person.name, changes.join(', '));

  res.json(await loadBoard(me));
});

app.post('/api/people-remove', async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Sign in to continue.' });
  if (!can(me, 'admin')) {
    return res.status(403).json({ error: 'Your account cannot remove people.' });
  }

  const found = await query('SELECT * FROM users WHERE id = $1', [req.body?.id]);
  const person = found.rows[0];
  if (!person) return res.status(404).json({ error: 'That person is not in the workspace.' });
  if (person.id === me.id) {
    return res.status(400).json({ error: 'You cannot remove your own account.' });
  }

  // Their sessions go, then their tasks, then the account itself.
  await query('DELETE FROM sessions WHERE user_id = $1', [person.id]);
  const tasks = await query('DELETE FROM todos WHERE created_by = $1', [person.id]);
  await query('DELETE FROM users WHERE id = $1', [person.id]);
  await log(me, 'user.removed', person.name, `${tasks.rowCount} task(s) removed with the account`);

  res.json(await loadBoard(me));
});

app.use((req, res) => res.status(404).json({ error: 'Not found.' }));

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ error: 'Something broke on the server.' });
});

export default app;
