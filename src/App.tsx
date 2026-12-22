import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from './api';
import Login from './Login';
import { EMPTY_PERMISSIONS, SWITCH_GROUPS, summary } from './permissions';
import type { ActivityRow, Bootstrap, Me, Permissions, Person, Todo } from './types';

type Filter = 'all' | 'mine' | 'open' | 'done';

const ACTION_LABEL: Record<string, string> = {
  'todo.created': 'added a task',
  'todo.completed': 'finished a task',
  'todo.reopened': 'reopened a task',
  'todo.updated': 'edited a task',
  'todo.deleted': 'deleted a task',
  'user.added': 'added a person',
  'user.removed': 'removed a person',
  'user.updated': 'changed access',
  'workspace.seeded': 'set up the workspace',
};

function dueInfo(due: string | null): { text: string; className: string } | null {
  if (!due) return null;
  const [year, month, day] = due.split('-').map(Number);
  const target = Date.UTC(year, month - 1, day);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((target - today) / 86400000);
  const short = new Date(target).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  if (days < 0) return { text: `Overdue · ${short}`, className: 'chip chip-late' };
  if (days === 0) return { text: 'Due today', className: 'chip chip-today' };
  if (days === 1) return { text: 'Due tomorrow', className: 'chip chip-due' };
  if (days <= 6) {
    return { text: `Due ${new Date(target).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}`, className: 'chip chip-due' };
  }
  return { text: `Due ${short}`, className: 'chip' };
}

function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

// Any link typed into a task's notes becomes a real, tappable link.
function linksIn(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s)]+/g) ?? [];
  return [...new Set(found)];
}

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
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
    const timer = setTimeout(() => setToast(null), 4200);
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
          const next = await api.board();
          if (alive) setData(next);
        } catch {
          /* the page shows a retry */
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
        api.board().then(setData).catch(() => undefined);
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
          api.board().then(setData).catch(() => showToast('Signed in, but the list did not load.'));
        }}
      />
    );
  }

  if (!data) {
    return (
      <div className="boot">
        <span className="label">Loading the list</span>
        <button className="btn-text" type="button" onClick={() => api.board().then(setData).catch(() => showToast('Still not loading.'))}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <Board
      data={data}
      onAdd={(title) => run(() => api.addTask(title))}
      onToggle={(todo) => run(() => api.updateTask(todo.id, { status: todo.status === 'done' ? 'open' : 'done' }))}
      onDelete={(todo) => run(() => api.deleteTask(todo.id), 'Task deleted.')}
      onAssign={(todo, personId) => run(() => api.updateTask(todo.id, { assigned_to: personId }), 'Assignee updated.')}
      onSaveTask={(todo, patch) => run(() => api.updateTask(todo.id, patch), 'Task updated.')}
      onAddPerson={(payload) => run(() => api.addPerson(payload), 'Person added.')}
      onUpdatePerson={(personId, patch) => run(() => api.updatePerson(personId, patch), 'Access updated.')}
      onRemovePerson={(personId) => run(() => api.removePerson(personId), 'Person removed.')}
      onSignOut={signOut}
      toast={toast}
      onDismissToast={() => setToast(null)}
    />
  );
}

interface BoardProps {
  data: Bootstrap;
  onAdd: (title: string) => Promise<void>;
  onToggle: (todo: Todo) => Promise<void>;
  onDelete: (todo: Todo) => Promise<void>;
  onAssign: (todo: Todo, personId: string | null) => Promise<void>;
  onSaveTask: (todo: Todo, patch: Record<string, unknown>) => Promise<void>;
  onAddPerson: (payload: { name: string; email: string; password: string; permissions: Permissions }) => Promise<void>;
  onUpdatePerson: (personId: number, patch: Record<string, unknown>) => Promise<void>;
  onRemovePerson: (personId: number) => Promise<void>;
  onSignOut: () => void;
  toast: { message: string; tone: 'error' | 'ok' } | null;
  onDismissToast: () => void;
}

function Board({
  data,
  onAdd,
  onToggle,
  onDelete,
  onAssign,
  onSaveTask,
  onAddPerson,
  onUpdatePerson,
  onRemovePerson,
  onSignOut,
  toast,
  onDismissToast,
}: BoardProps) {
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openTask, setOpenTask] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const { me, todos, people } = data;
  const managesPeople = Boolean(people);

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
        <div className="topbar-inner">
          <div className="topbar-brand">
            <span className="brand-dot" aria-hidden="true">P</span>
            <span className="brand-name">Team Ledger</span>
          </div>

          <div className="topbar-right">
            <button className="btn-text" type="button" onClick={() => setPanelOpen(true)}>
              {managesPeople ? 'People' : 'Your access'}
            </button>
            <span className="who">
              <span className="avatar" aria-hidden="true">{initials(me.name)}</span>
              <span className="who-name">{me.name.split(' ')[0]}</span>
            </span>
            <button className="btn-text" type="button" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="main">
        <div className="dayhead">
          <h1>{heading}</h1>
          <p className="counts">
            {openCount} open · {doneCount} done · shared with everyone at Pulsive
          </p>
        </div>

        {me.permissions.add ? (
          <form className="addbar" onSubmit={submitDraft}>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Add a task for the team…"
              aria-label="New task"
              maxLength={200}
            />
            <button className="btn-primary" type="submit" disabled={!draft.trim() || pending}>
              {pending ? 'Adding' : 'Add'}
            </button>
          </form>
        ) : (
          <p className="addbar-blocked">Your account cannot add tasks. Ask an admin to switch that on.</p>
        )}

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
        </div>

        {visible.length === 0 ? (
          <p className="empty">{filter === 'done' ? 'Nothing finished yet.' : 'Nothing on the list yet.'}</p>
        ) : (
          <div className="tasks">
            {visible.map((todo) => (
              <TaskCard
                key={todo.id}
                todo={todo}
                me={me}
                people={people}
                expanded={openTask === todo.id}
                onExpand={() => setOpenTask(openTask === todo.id ? null : todo.id)}
                onToggle={() => onToggle(todo)}
                onDelete={() => onDelete(todo)}
                onAssign={(personId) => onAssign(todo, personId)}
                onSave={(patch) => onSaveTask(todo, patch)}
              />
            ))}
          </div>
        )}
      </main>

      <AccessPanel
        open={panelOpen}
        data={data}
        onClose={() => setPanelOpen(false)}
        onAddPerson={onAddPerson}
        onUpdatePerson={onUpdatePerson}
        onRemovePerson={onRemovePerson}
      />

      {toast ? (
        <button className={`toast toast-${toast.tone}`} type="button" onClick={onDismissToast}>
          {toast.message}
        </button>
      ) : null}
    </div>
  );
}

function TaskCard({
  todo,
  me,
  people,
  expanded,
  onExpand,
  onToggle,
  onDelete,
  onAssign,
  onSave,
}: {
  todo: Todo;
  me: Me;
  people: Person[] | null;
  expanded: boolean;
  onExpand: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onAssign: (personId: string | null) => void;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const due = dueInfo(todo.due_date);
  const done = todo.status === 'done';
  const links = linksIn(todo.notes || '');

  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(todo.title);
  const [notes, setNotes] = useState(todo.notes ?? '');
  const [priority, setPriority] = useState(todo.priority);
  const [dueDate, setDueDate] = useState(todo.due_date ?? '');
  const [saving, setSaving] = useState(false);

  function startEditing() {
    setTitle(todo.title);
    setNotes(todo.notes ?? '');
    setPriority(todo.priority);
    setDueDate(todo.due_date ?? '');
    setEditing(true);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !title.trim()) return;
    setSaving(true);
    await onSave({ title: title.trim(), notes, priority, due_date: dueDate || null });
    setSaving(false);
    setEditing(false);
  }

  return (
    <div className={`task${done ? ' is-done' : ''}`}>
      <div className="task-line">
        {todo.can_complete ? (
          <button
            type="button"
            className={`task-check${done ? ' is-done' : ''}`}
            aria-label={done ? `Reopen ${todo.title}` : `Mark ${todo.title} done`}
            aria-pressed={done}
            onClick={onToggle}
          />
        ) : (
          <span className={`task-check is-static${done ? ' is-done' : ''}`} aria-hidden="true" />
        )}

        <button
          type="button"
          className="task-title"
          aria-expanded={expanded}
          onClick={onExpand}
          style={{ border: 0, background: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
        >
          {todo.title}
        </button>

        <span className="task-side">
          {todo.priority === 'high' && !done ? <span className="chip chip-high">High</span> : null}
          {due ? <span className={due.className}>{due.text}</span> : null}
          <span className="task-caret" aria-hidden="true">{expanded ? '▴' : '▾'}</span>
        </span>
      </div>

      {expanded ? (
        <div className="task-body">
          {editing ? (
            <form className="edit-form" onSubmit={save}>
              <label className="field">
                <span className="field-label">Task</span>
                <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
              </label>
              <label className="field">
                <span className="field-label">Notes and links</span>
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={3}
                  placeholder="Anything this task needs. Paste a link and it becomes tappable."
                />
              </label>
              <div className="edit-controls">
                <label className="field">
                  <span className="field-label">Priority</span>
                  <select className="mini-select" value={priority} onChange={(event) => setPriority(event.target.value as Todo['priority'])}>
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Due</span>
                  <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
                </label>
                <button className="btn-primary" type="submit" disabled={saving}>
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button className="btn-text" type="button" onClick={() => setEditing(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              {todo.notes ? <p className="task-notes">{todo.notes}</p> : null}

              {links.length ? (
                <div className="task-links">
                  {links.map((link) => (
                    <a key={link} className="task-link" href={link} target="_blank" rel="noreferrer">
                      {link.replace(/^https?:\/\//, '').slice(0, 48)}
                    </a>
                  ))}
                </div>
              ) : null}

              <div className="task-meta">
                <span>{todo.created_by === me.id ? 'Added by you' : `Added by ${todo.created_by_name ?? 'someone'}`}</span>
                {todo.assigned_to_name ? (
                  <span>{todo.assigned_to === me.id ? 'Assigned to you' : `Assigned to ${todo.assigned_to_name}`}</span>
                ) : (
                  <span>Not assigned</span>
                )}
                <span>{todo.priority === 'high' ? 'High priority' : todo.priority === 'low' ? 'Low priority' : 'Normal priority'}</span>
              </div>

              <div className="task-actions">
                {me.permissions.assign && people ? (
                  <select
                    className="mini-select"
                    value={todo.assigned_to ?? ''}
                    aria-label={`Assignee for ${todo.title}`}
                    onChange={(event) => onAssign(event.target.value || null)}
                  >
                    <option value="">Assign to…</option>
                    {people
                      .filter((person) => person.active)
                      .map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                        </option>
                      ))}
                  </select>
                ) : null}
                {todo.can_edit ? (
                  <button className="btn-text" type="button" onClick={startEditing}>
                    Edit task
                  </button>
                ) : null}
                {todo.can_delete ? (
                  <button className="task-delete" type="button" onClick={onDelete}>
                    Delete
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch${checked ? ' is-on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-track" aria-hidden="true">
        <span className="switch-dot" />
      </span>
    </button>
  );
}

function SwitchList({
  permissions,
  disabled,
  onChange,
}: {
  permissions: Permissions;
  disabled: boolean;
  onChange: (key: keyof Permissions, next: boolean) => void;
}) {
  return (
    <>
      {SWITCH_GROUPS.map((group) => (
        <div className="perm-group" key={group.group}>
          <div className="perm-group-label">{group.group}</div>
          {group.switches.map((item) => (
            <div className="perm-row" key={item.key}>
              <span className="perm-label">{item.label}</span>
              <Switch
                label={`${item.label}: ${permissions[item.key] ? 'on' : 'off'}`}
                checked={permissions[item.key]}
                disabled={disabled}
                onChange={(next) => onChange(item.key, next)}
              />
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

function AccessPanel({
  open,
  data,
  onClose,
  onAddPerson,
  onUpdatePerson,
  onRemovePerson,
}: {
  open: boolean;
  data: Bootstrap;
  onClose: () => void;
  onAddPerson: (payload: { name: string; email: string; password: string; permissions: Permissions }) => Promise<void>;
  onUpdatePerson: (personId: number, patch: Record<string, unknown>) => Promise<void>;
  onRemovePerson: (personId: number) => Promise<void>;
}) {
  const { me, people, activity } = data;
  const canChangePrivileges = me.permissions.admin;
  const canManagePeople = me.permissions.admin;

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    permissions: { ...EMPTY_PERMISSIONS, add: true, editOwn: true },
  });
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);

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
      <aside className={`drawer${open ? ' is-open' : ''}`} aria-hidden={!open} aria-label="Access">
        <div className="drawer-head">
          <div>
            <span className="label">Access</span>
            <h2>{people ? 'Who can do what' : 'Your access'}</h2>
          </div>
          <button className="btn-icon" type="button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {!people ? (
          <div className="section">
            <div className="section-title">Your switches</div>
            <p className="drawer-fine" style={{ marginTop: 0, marginBottom: 12 }}>
              Set by an admin. The server checks each one on every action.
            </p>
            <SwitchList permissions={me.permissions} disabled onChange={() => undefined} />
          </div>
        ) : (
          <>
            <div className="section">
              <div className="section-title">People</div>
              {people.map((person) => {
                const isMe = person.id === me.id;
                return (
                  <div className="person" key={person.id}>
                    <div className="person-top">
                      <span className="avatar" aria-hidden="true">{initials(person.name)}</span>
                      <span className="person-id">
                        <span className="person-name">
                          {person.name}
                          {isMe ? <span className="you">you</span> : null}
                        </span>
                        <span className="person-email">{person.email}</span>
                      </span>
                      {canManagePeople && !isMe ? (
                        <span className="person-actions">
                          <button
                            type="button"
                            className={`pill-btn${person.active ? ' is-on' : ''}`}
                            onClick={() => void onUpdatePerson(person.id, { active: !person.active })}
                          >
                            {person.active ? 'Active' : 'Paused'}
                          </button>
                          <button
                            type="button"
                            className={`pill-btn is-danger${confirming === person.id ? ' is-armed' : ''}`}
                            onClick={() => {
                              if (confirming === person.id) {
                                setConfirming(null);
                                void onRemovePerson(person.id);
                              } else {
                                setConfirming(person.id);
                              }
                            }}
                          >
                            {confirming === person.id ? 'Sure?' : 'Remove'}
                          </button>
                        </span>
                      ) : (
                        <span className="pill-btn" style={{ marginLeft: 'auto' }}>
                          {person.active ? 'Active' : 'Paused'}
                        </span>
                      )}
                    </div>

                    <p className="person-summary">{summary(person.permissions)}</p>

                    <SwitchList
                      permissions={person.permissions}
                      disabled={!canChangePrivileges || isMe}
                      onChange={(key, next) =>
                        void onUpdatePerson(person.id, { permissions: { ...person.permissions, [key]: next } })
                      }
                    />
                  </div>
                );
              })}
            </div>

            {canManagePeople ? (
              <div className="section">
                <div className="section-title">Add someone</div>
                <form
                  className="edit-form"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (saving) return;
                    setSaving(true);
                    await onAddPerson({ ...form, email: form.email.trim() });
                    setSaving(false);
                    setForm({ name: '', email: '', password: '', permissions: { ...EMPTY_PERMISSIONS, add: true, editOwn: true } });
                  }}
                >
                  <label className="field">
                    <span className="field-label">Name</span>
                    <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
                  </label>
                  <label className="field">
                    <span className="field-label">Email</span>
                    <input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required />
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

                  <div>
                    <div className="perm-group-label">Start them with</div>
                    <SwitchList
                      permissions={form.permissions}
                      disabled={false}
                      onChange={(key, next) => setForm({ ...form, permissions: { ...form.permissions, [key]: next } })}
                    />
                  </div>

                  <button className="btn-primary" type="submit" disabled={saving}>
                    {saving ? 'Adding…' : 'Add to workspace'}
                  </button>
                </form>
              </div>
            ) : null}

            {activity ? (
              <div className="section">
                <div className="section-title">Activity</div>
                {activity.length ? (
                  <ul className="activity">
                    {activity.map((row: ActivityRow) => (
                      <li key={row.id}>
                        <span className="activity-time">{clockTime(row.created_at)}</span>
                        <span className="activity-text">
                          <b>{row.actor_name.split(' ')[0]}</b> {ACTION_LABEL[row.action] || row.action}
                          {row.detail ? <span className="activity-detail"> · {row.detail}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="drawer-fine">Nothing logged yet.</p>
                )}
              </div>
            ) : null}
          </>
        )}
      </aside>
    </>
  );
}
