import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from './api';
import Login from './Login';
import type { ActivityRow, Bootstrap, Me, Member, Role, Todo } from './types';

type Filter = 'all' | 'mine' | 'open' | 'done';

const ACTION_LABEL: Record<string, string> = {
  'todo.created': 'added a task',
  'todo.completed': 'finished a task',
  'todo.reopened': 'reopened a task',
  'todo.updated': 'edited a task',
  'todo.deleted': 'deleted a task',
  'user.added': 'added a person',
  'user.updated': 'changed access',
  'workspace.seeded': 'set up the workspace',
};

const PRIORITY_LABEL: Record<string, string> = { high: 'High', normal: 'Normal', low: 'Low' };

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dueInfo(due: string | null): { text: string; tone: 'overdue' | 'today' | 'soon' | 'later' } | null {
  if (!due) return null;
  const [year, month, day] = due.split('-').map(Number);
  const target = Date.UTC(year, month - 1, day);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((target - today) / 86400000);
  const short = new Date(target).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  if (days < 0) return { text: `Overdue · ${short}`, tone: 'overdue' };
  if (days === 0) return { text: 'Due today', tone: 'today' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'soon' };
  if (days <= 6) return { text: `Due ${new Date(target).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}`, tone: 'soon' };
  return { text: `Due ${short}`, tone: 'later' };
}

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [data, setData] = useState<Bootstrap | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'error' | 'ok' } | null>(null);

  const showToast = useCallback((message: string, tone: 'error' | 'ok' = 'error') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let alive = true;
    api
      .me()
      .then(async (result) => {
        if (!alive) return;
        if (!result.me) {
          setMe(null);
          return;
        }
        setMe(result.me);
        try {
          const next = await api.bootstrap();
          if (alive) setData(next);
        } catch {
          /* the ledger shows a retry below */
        }
      })
      .catch(() => alive && setMe(null));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!me) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        api.bootstrap().then(setData).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(refresh, 25000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(timer);
    };
  }, [me]);

  const run = useCallback(
    async (work: () => Promise<Bootstrap>, successMessage?: string) => {
      try {
        const next = await work();
        setData(next);
        if (successMessage) showToast(successMessage, 'ok');
      } catch (error) {
        showToast(error instanceof ApiError ? error.message : 'That did not go through. Try again.');
      }
    },
    [showToast],
  );

  async function signOut() {
    try {
      await api.logout();
    } catch {
      /* signing out locally is enough */
    }
    setMe(null);
    setData(null);
  }

  if (me === undefined) {
    return (
      <div className="boot">
        <span className="label">Opening the ledger</span>
      </div>
    );
  }

  if (me === null) {
    return (
      <Login
        onSignedIn={(signedIn) => {
          setMe(signedIn);
          api.bootstrap().then(setData).catch(() => showToast('Signed in, but the list did not load.'));
        }}
      />
    );
  }

  if (!data) {
    return (
      <div className="boot">
        <span className="label">Loading the list</span>
        <button className="link-btn" type="button" onClick={() => api.bootstrap().then(setData).catch(() => showToast('Still not loading.'))}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <Ledger
      data={data}
      onAdd={(title) => run(() => api.addTodo(title))}
      onToggle={(todo) => run(() => api.updateTodo(todo.id, { status: todo.status === 'done' ? 'open' : 'done' }))}
      onDelete={(todo) => run(() => api.deleteTodo(todo.id), 'Task deleted.')}
      onAssign={(todo, userId) => run(() => api.updateTodo(todo.id, { assigned_to: userId }), 'Assignee updated.')}
      onAddUser={(payload) => run(() => api.addUser(payload), 'Person added.')}
      onUpdateUser={(userId, patch) => run(() => api.updateUser(userId, patch), 'Access updated.')}
      onSignOut={signOut}
      onError={showToast}
      toast={toast}
      onDismissToast={() => setToast(null)}
    />
  );
}

interface LedgerProps {
  data: Bootstrap;
  onAdd: (title: string) => Promise<void>;
  onToggle: (todo: Todo) => Promise<void>;
  onDelete: (todo: Todo) => Promise<void>;
  onAssign: (todo: Todo, userId: string | null) => Promise<void>;
  onAddUser: (payload: { name: string; email: string; password: string; role: Role }) => Promise<void>;
  onUpdateUser: (userId: string, patch: Record<string, unknown>) => Promise<void>;
  onSignOut: () => void;
  onError: (message: string) => void;
  toast: { message: string; tone: 'error' | 'ok' } | null;
  onDismissToast: () => void;
}

function Ledger({
  data,
  onAdd,
  onToggle,
  onDelete,
  onAssign,
  onAddUser,
  onUpdateUser,
  onSignOut,
  toast,
  onDismissToast,
}: LedgerProps) {
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const { me, todos, members, capabilities } = data;
  const isAdmin = me.role === 'admin';

  const openCount = todos.filter((todo) => todo.status === 'open').length;
  const doneCount = todos.filter((todo) => todo.status === 'done').length;

  const visible = useMemo(() => {
    return todos.filter((todo) => {
      if (filter === 'mine') return todo.created_by === me.id || todo.assigned_to === me.id;
      if (filter === 'open') return todo.status === 'open';
      if (filter === 'done') return todo.status === 'done';
      return true;
    });
  }, [todos, filter, me.id]);

  const heading = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  async function submitDraft(event: React.FormEvent) {
    event.preventDefault();
    const title = draft.trim();
    if (!title || pending) return;
    setPending(true);
    await onAdd(title);
    setDraft('');
    setPending(false);
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-mark">
          <span className="mark-word">Pulsive</span>
          <span className="mark-sub">Team Ledger</span>
        </div>

        <div className="topbar-right">
          <button className="people-toggle" type="button" onClick={() => setRosterOpen(true)}>
            People<span className="people-count">{members.length}</span>
          </button>
          <div className="whoami">
            <span className="whoami-initials" aria-hidden="true">{initials(me.name)}</span>
            <span className="whoami-name">{me.name}</span>
            <span className={`badge badge-${me.role}`}>{me.role}</span>
          </div>
          <button className="link-btn" type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </header>

      <div className="layout">
        <aside className={`roster${rosterOpen ? ' roster-open' : ''}`} aria-label="People in this workspace">
          <div className="roster-head">
            <span className="label">In the room</span>
            <button className="roster-close" type="button" onClick={() => setRosterOpen(false)} aria-label="Close people">
              Close
            </button>
          </div>

          <ul className="roster-list">
            {members.map((member) => (
              <li key={member.id} className={`roster-person${member.active ? '' : ' is-paused'}`}>
                <span className="avatar" aria-hidden="true">{initials(member.name)}</span>
                <span className="roster-person-main">
                  <span className="roster-person-name">
                    {member.name}
                    {member.id === me.id ? <span className="you">you</span> : null}
                  </span>
                  <span className="roster-person-meta">
                    {member.role} · {member.open_count} open
                  </span>
                </span>
              </li>
            ))}
          </ul>

          <div className="roster-access">
            <span className="label">Access</span>
            {isAdmin ? (
              <button className="btn-line" type="button" onClick={() => setDrawerOpen(true)}>
                Manage access
              </button>
            ) : (
              <button className="btn-line btn-line-locked" type="button" onClick={() => setDrawerOpen(true)}>
                <span className="lock" aria-hidden="true">&#9679;</span> Manage access
              </button>
            )}
            <p className="roster-note">
              {isAdmin
                ? 'You can add people, change roles and reassign anyone\u2019s work.'
                : 'Admins add people and change roles. You can add tasks and finish your own.'}
            </p>
          </div>

          <p className="roster-foot">Everything on this list is visible to everyone at Pulsive.</p>
        </aside>

        <main className="ledger">
          <div className="dayhead">
            <h1>{heading}</h1>
            <p className="counts">
              <span>{openCount} open</span>
              <span className="dot" aria-hidden="true" />
              <span>{doneCount} done</span>
              <span className="dot" aria-hidden="true" />
              <span>shared list</span>
            </p>
          </div>

          <form className="addrow" onSubmit={submitDraft}>
            <span className="addrow-plus" aria-hidden="true">+</span>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Add to the shared list…"
              aria-label="New task"
              maxLength={200}
            />
            <button type="submit" disabled={!draft.trim() || pending}>
              {pending ? 'Adding' : 'Add'}
            </button>
          </form>

          <div className="filters" role="tablist" aria-label="Filter tasks">
            {(['all', 'mine', 'open', 'done'] as Filter[]).map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={filter === option}
                className={`filter${filter === option ? ' is-active' : ''}`}
                onClick={() => setFilter(option)}
              >
                {option === 'all' ? 'Everything' : option === 'mine' ? 'Mine' : option === 'open' ? 'Open' : 'Done'}
              </button>
            ))}
            <span className="filters-count">{visible.length}</span>
          </div>

          {visible.length === 0 ? (
            <p className="empty">
              {filter === 'done'
                ? 'Nothing finished yet. It will collect here.'
                : filter === 'mine'
                  ? 'Nothing of yours on the list. Add the first one above.'
                  : 'The list is clear.'}
            </p>
          ) : (
            <ul className="rows">
              {visible.map((todo, index) => (
                <TodoRow
                  key={todo.id}
                  todo={todo}
                  me={me}
                  members={members}
                  canAssign={capabilities.canAssign}
                  canDelete={capabilities.canDeleteAny || todo.created_by === me.id || todo.assigned_to === me.id}
                  index={index}
                  onToggle={() => onToggle(todo)}
                  onDelete={() => onDelete(todo)}
                  onAssign={(userId) => onAssign(todo, userId)}
                />
              ))}
            </ul>
          )}
        </main>
      </div>

      {rosterOpen ? <div className="scrim" onClick={() => setRosterOpen(false)} aria-hidden="true" /> : null}

      <AccessDrawer
        open={drawerOpen}
        data={data}
        onClose={() => setDrawerOpen(false)}
        onAddUser={onAddUser}
        onUpdateUser={onUpdateUser}
      />

      {toast ? (
        <button className={`toast toast-${toast.tone}`} type="button" onClick={onDismissToast}>
          {toast.message}
        </button>
      ) : null}
    </div>
  );
}

function TodoRow({
  todo,
  me,
  members,
  canAssign,
  canDelete,
  index,
  onToggle,
  onDelete,
  onAssign,
}: {
  todo: Todo;
  me: Me;
  members: Member[];
  canAssign: boolean;
  canDelete: boolean;
  index: number;
  onToggle: () => void;
  onDelete: () => void;
  onAssign: (userId: string | null) => void;
}) {
  const due = dueInfo(todo.due_date);
  const done = todo.status === 'done';

  return (
    <li className={`row${done ? ' is-done' : ''}`} style={{ animationDelay: `${Math.min(index, 12) * 26}ms` }}>
      <button
        type="button"
        className={`check${done ? ' is-checked' : ''}`}
        aria-label={done ? `Reopen ${todo.title}` : `Mark ${todo.title} done`}
        aria-pressed={done}
        onClick={onToggle}
      />

      <div className="row-body">
        <span className="row-title">{todo.title}</span>
        <div className="row-meta">
          <span className={`prio prio-${todo.priority}`}>{PRIORITY_LABEL[todo.priority]}</span>
          {todo.assigned_to_name ? (
            <span className="meta-item">
              {todo.assigned_to === me.id ? 'on you' : `with ${todo.assigned_to_name.split(' ')[0]}`}
            </span>
          ) : (
            <span className="meta-item meta-quiet">unassigned</span>
          )}
          {due ? <span className={`meta-item due-${due.tone}`}>{due.text}</span> : null}
          <span className="meta-item meta-quiet">
            {todo.created_by === me.id ? 'added by you' : `added by ${(todo.created_by_name || 'someone').split(' ')[0]}`}
          </span>
        </div>
        {todo.notes ? <p className="row-notes">{todo.notes}</p> : null}
      </div>

      <div className="row-actions">
        {canAssign ? (
          <select
            className="assign"
            value={todo.assigned_to ?? ''}
            aria-label={`Assignee for ${todo.title}`}
            onChange={(event) => onAssign(event.target.value || null)}
          >
            <option value="">Unassigned</option>
            {members
              .filter((member) => member.active)
              .map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
          </select>
        ) : null}
        {canDelete ? (
          <button type="button" className="row-delete" onClick={onDelete} aria-label={`Delete ${todo.title}`}>
            Delete
          </button>
        ) : (
          <span className="row-locked" title="Only an admin can delete someone else's task">
            locked
          </span>
        )}
      </div>
    </li>
  );
}

function AccessDrawer({
  open,
  data,
  onClose,
  onAddUser,
  onUpdateUser,
}: {
  open: boolean;
  data: Bootstrap;
  onClose: () => void;
  onAddUser: (payload: { name: string; email: string; password: string; role: Role }) => Promise<void>;
  onUpdateUser: (userId: string, patch: Record<string, unknown>) => Promise<void>;
}) {
  const { me, members, activity, capabilities } = data;
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'member' as Role });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) setForm({ name: '', email: '', password: '', role: 'member' });
  }, [open]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    if (open) document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <>
      <div className={`scrim${open ? ' is-on' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside className={`drawer${open ? ' is-open' : ''}`} aria-hidden={!open} aria-label="Access control">
        <div className="drawer-head">
          <div>
            <span className="label">Access</span>
            <h2>{capabilities.canManageUsers ? 'People and privileges' : 'Admins only'}</h2>
          </div>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="Close access panel">
            Close
          </button>
        </div>

        {!capabilities.canManageUsers ? (
          <div className="drawer-locked">
            <p>
              You are signed in as a member. You can add tasks and finish your own, but adding people and changing
              roles sits with an admin.
            </p>
            <table className="matrix">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Admin</th>
                  <th>Member</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>Add a task</td><td>Yes</td><td>Yes</td></tr>
                <tr><td>Finish own or assigned work</td><td>Yes</td><td>Yes</td></tr>
                <tr><td>Edit someone else&rsquo;s task</td><td>Yes</td><td>No</td></tr>
                <tr><td>Assign work to people</td><td>Yes</td><td>No</td></tr>
                <tr><td>Delete anyone&rsquo;s task</td><td>Yes</td><td>No</td></tr>
                <tr><td>Add people, change roles</td><td>Yes</td><td>No</td></tr>
                <tr><td>Read the activity log</td><td>Yes</td><td>No</td></tr>
              </tbody>
            </table>
            <p className="drawer-fine">The server enforces this too, not just the screen.</p>
          </div>
        ) : (
          <>
            <section className="drawer-section">
              <span className="label">People</span>
              <ul className="people">
                {members.map((member) => (
                  <li key={member.id} className="person">
                    <div className="person-top">
                      <span className="avatar" aria-hidden="true">{initials(member.name)}</span>
                      <span className="person-id">
                        <span className="person-name">
                          {member.name}
                          {member.id === me.id ? <span className="you">you</span> : null}
                        </span>
                        <span className="person-email">{member.email}</span>
                      </span>
                    </div>
                    <div className="person-controls">
                      <label className="mini-field">
                        <span>Role</span>
                        <select
                          value={member.role}
                          onChange={(event) => void onUpdateUser(member.id, { role: event.target.value })}
                          disabled={member.id === me.id}
                        >
                          <option value="admin">Admin</option>
                          <option value="member">Member</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        className={`mini-toggle${member.active ? ' is-on' : ''}`}
                        disabled={member.id === me.id}
                        onClick={() => void onUpdateUser(member.id, { active: !member.active })}
                      >
                        {member.active ? 'Active' : 'Paused'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="drawer-section">
              <span className="label">Add someone</span>
              <form
                className="add-person"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (saving) return;
                  setSaving(true);
                  await onAddUser({ ...form, email: form.email.trim() });
                  setSaving(false);
                  setForm({ name: '', email: '', password: '', role: 'member' });
                }}
              >
                <label className="field">
                  <span className="field-label">Name</span>
                  <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
                </label>
                <label className="field">
                  <span className="field-label">Email</span>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => setForm({ ...form, email: event.target.value })}
                    required
                  />
                </label>
                <label className="field">
                  <span className="field-label">Starting password</span>
                  <input
                    value={form.password}
                    onChange={(event) => setForm({ ...form, password: event.target.value })}
                    minLength={8}
                    placeholder="at least 8 characters"
                    required
                  />
                </label>
                <div className="segmented" role="group" aria-label="Starting role">
                  {(['member', 'admin'] as Role[]).map((role) => (
                    <button
                      key={role}
                      type="button"
                      className={form.role === role ? 'is-on' : ''}
                      onClick={() => setForm({ ...form, role })}
                    >
                      {role === 'member' ? 'Member' : 'Admin'}
                    </button>
                  ))}
                </div>
                <button className="btn-ink btn-small" type="submit" disabled={saving}>
                  {saving ? 'Adding…' : 'Add to workspace'}
                </button>
              </form>
            </section>

            <section className="drawer-section">
              <span className="label">Activity</span>
              {activity && activity.length ? (
                <ul className="activity">
                  {activity.map((row: ActivityRow) => (
                    <li key={row.id}>
                      <span className="activity-time">{clockTime(row.created_at)}</span>
                      <span className="activity-text">
                        <b>{row.actor_name.split(' ')[0]}</b> {ACTION_LABEL[row.action] || row.action}
                        {row.detail ? <span className="activity-detail"> — {row.detail}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="drawer-fine">Nothing logged yet.</p>
              )}
            </section>
          </>
        )}
      </aside>
    </>
  );
}
