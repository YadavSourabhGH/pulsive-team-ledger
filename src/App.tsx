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
  'user.updated': 'changed access',
  'workspace.seeded': 'set up the workspace',
};

const PRIORITY_LABEL: Record<string, string> = { high: 'High', normal: 'Normal', low: 'Low' };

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
  if (days <= 6) {
    return { text: `Due ${new Date(target).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}`, tone: 'soon' };
  }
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
          const next = await api.board();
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
        <button
          className="link-btn"
          type="button"
          onClick={() => api.board().then(setData).catch(() => showToast('Still not loading.'))}
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <Ledger
      data={data}
      onAdd={(title) => run(() => api.addTask(title))}
      onToggle={(todo) => run(() => api.updateTask(todo.id, { status: todo.status === 'done' ? 'open' : 'done' }))}
      onDelete={(todo) => run(() => api.deleteTask(todo.id), 'Task deleted.')}
      onAssign={(todo, personId) => run(() => api.updateTask(todo.id, { assigned_to: personId }), 'Assignee updated.')}
      onAddPerson={(payload) => run(() => api.addPerson(payload), 'Person added.')}
      onUpdatePerson={(personId, patch) => run(() => api.updatePerson(personId, patch), 'Access updated.')}
      onSignOut={signOut}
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
  onAssign: (todo: Todo, personId: string | null) => Promise<void>;
  onAddPerson: (payload: { name: string; email: string; password: string; permissions: Permissions }) => Promise<void>;
  onUpdatePerson: (personId: number, patch: Record<string, unknown>) => Promise<void>;
  onSignOut: () => void;
  toast: { message: string; tone: 'error' | 'ok' } | null;
  onDismissToast: () => void;
}

function Ledger({ data, onAdd, onToggle, onDelete, onAssign, onAddPerson, onUpdatePerson, onSignOut, toast, onDismissToast }: LedgerProps) {
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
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
        <div className="topbar-mark">
          <span className="mark-word">Pulsive</span>
          <span className="mark-sub">Team Ledger</span>
        </div>
        <div className="topbar-right">
          {people ? (
            <button className="people-toggle" type="button" onClick={() => setRosterOpen(true)}>
              People<span className="people-count">{people.length}</span>
            </button>
          ) : null}
          <div className="whoami">
            <span className="whoami-initials" aria-hidden="true">{initials(me.name)}</span>
            <span className="whoami-name">{me.name}</span>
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

          {people ? (
            <ul className="roster-list">
              {people.map((person) => (
                <li key={person.id} className={`roster-person${person.active ? '' : ' is-paused'}`}>
                  <span className="avatar" aria-hidden="true">{initials(person.name)}</span>
                  <span className="roster-person-main">
                    <span className="roster-person-name">
                      {person.name}
                      {person.id === me.id ? <span className="you">you</span> : null}
                    </span>
                    <span className="roster-person-meta">{summary(person.permissions)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="roster-note">
              {me.name}, {summary(me.permissions)}.
            </p>
          )}

          <div className="roster-access">
            <span className="label">Access</span>
            <button className="btn-line" type="button" onClick={() => setDrawerOpen(true)}>
              {managesPeople ? 'Manage access' : 'Your access'}
            </button>
            <p className="roster-note">
              {managesPeople
                ? 'Every switch is per person, and the server checks it on each action.'
                : 'What you can do here is set per person by whoever manages access.'}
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

          {me.permissions.add ? (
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
          ) : (
            <p className="addrow-blocked">Your account cannot add tasks. Ask whoever manages access for that switch.</p>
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
            <span className="filters-count">{visible.length}</span>
          </div>

          {visible.length === 0 ? (
            <p className="empty">
              {filter === 'done' ? 'Nothing finished yet. It will collect here.' : 'The list is clear.'}
            </p>
          ) : (
            <ul className="rows">
              {visible.map((todo, index) => (
                <TodoRow
                  key={todo.id}
                  todo={todo}
                  me={me}
                  people={people}
                  canAssign={me.permissions.assign}
                  index={index}
                  onToggle={() => onToggle(todo)}
                  onDelete={() => onDelete(todo)}
                  onAssign={(personId) => onAssign(todo, personId)}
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
        onAddPerson={onAddPerson}
        onUpdatePerson={onUpdatePerson}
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
  people,
  canAssign,
  index,
  onToggle,
  onDelete,
  onAssign,
}: {
  todo: Todo;
  me: Me;
  people: Person[] | null;
  canAssign: boolean;
  index: number;
  onToggle: () => void;
  onDelete: () => void;
  onAssign: (personId: string | null) => void;
}) {
  const due = dueInfo(todo.due_date);
  const done = todo.status === 'done';

  return (
    <li className={`row${done ? ' is-done' : ''}`} style={{ animationDelay: `${Math.min(index, 12) * 26}ms` }}>
      {todo.can_complete ? (
        <button
          type="button"
          className={`check${done ? ' is-checked' : ''}`}
          aria-label={done ? `Reopen ${todo.title}` : `Mark ${todo.title} done`}
          aria-pressed={done}
          onClick={onToggle}
        />
      ) : (
        <span className={`check check-static${done ? ' is-checked' : ''}`} aria-hidden="true" />
      )}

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

      {canAssign || todo.can_delete ? (
        <div className="row-actions">
          {canAssign && people ? (
            <select
              className="assign"
              value={todo.assigned_to ?? ''}
              aria-label={`Assignee for ${todo.title}`}
              onChange={(event) => onAssign(event.target.value || null)}
            >
              <option value="">Unassigned</option>
              {people
                .filter((person) => person.active)
                .map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
            </select>
          ) : null}
          {todo.can_delete ? (
            <button type="button" className="row-delete" onClick={onDelete} aria-label={`Delete ${todo.title}`}>
              Delete
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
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
          <span className="perm-group-label">{group.group}</span>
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

function AccessDrawer({
  open,
  data,
  onClose,
  onAddPerson,
  onUpdatePerson,
}: {
  open: boolean;
  data: Bootstrap;
  onClose: () => void;
  onAddPerson: (payload: { name: string; email: string; password: string; permissions: Permissions }) => Promise<void>;
  onUpdatePerson: (personId: number, patch: Record<string, unknown>) => Promise<void>;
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

  useEffect(() => {
    if (!open) {
      setForm({ name: '', email: '', password: '', permissions: { ...EMPTY_PERMISSIONS, add: true, editOwn: true } });
    }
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
            <h2>{people ? 'Who can do what' : 'Your access'}</h2>
          </div>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="Close access panel">
            Close
          </button>
        </div>

        {!people ? (
          <div className="drawer-locked">
            <p>Your switches, set by whoever manages access here:</p>
            <div className="perm-group">
              {SWITCH_GROUPS.flatMap((group) =>
                group.switches.map((item) => (
                  <div className="perm-row" key={item.key}>
                    <span className="perm-label">{item.label}</span>
                    <b className={`own-flag${me.permissions[item.key] ? ' is-on' : ''}`}>
                      {me.permissions[item.key] ? 'On' : 'Off'}
                    </b>
                  </div>
                )),
              )}
            </div>
            <p className="drawer-fine">
              The server checks every one of these on each action, not just the screen.
            </p>
          </div>
        ) : (
          <>
            <section className="drawer-section">
              <span className="label">People</span>
              <ul className="people">
                {people.map((person) => {
                  const isMe = person.id === me.id;
                  return (
                    <li key={person.id} className="person">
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
                          <button
                            type="button"
                            className={`mini-toggle${person.active ? ' is-on' : ''}`}
                            onClick={() => void onUpdatePerson(person.id, { active: !person.active })}
                          >
                            {person.active ? 'Active' : 'Paused'}
                          </button>
                        ) : (
                          <span className={`mini-state${person.active ? ' is-on' : ''}`}>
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
                    </li>
                  );
                })}
              </ul>
            </section>

            {canManagePeople ? (
              <section className="drawer-section">
                <span className="label">Add someone</span>
                <form
                  className="add-person"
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

                  <div className="new-person-perms">
                    <span className="perm-group-label">Start them with</span>
                    <SwitchList
                      permissions={form.permissions}
                      disabled={false}
                      onChange={(key, next) => setForm({ ...form, permissions: { ...form.permissions, [key]: next } })}
                    />
                  </div>

                  <button className="btn-ink btn-small" type="submit" disabled={saving}>
                    {saving ? 'Adding…' : 'Add to workspace'}
                  </button>
                </form>
              </section>
            ) : null}

            {activity ? (
              <section className="drawer-section">
                <span className="label">Activity</span>
                {activity.length ? (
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
            ) : null}
          </>
        )}
      </aside>
    </>
  );
}
