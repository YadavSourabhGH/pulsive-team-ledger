# Pulsive Team Ledger — the one page to read before the call

Live: https://pulsive-ledger.vercel.app · Code: see the repo link in the chat

## 1. How a request flows

Clicking the checkbox on a task runs `toggleTask` in `src/App.tsx`, which calls
`api.updateTodo(id, { status: 'done' })` in `src/api.ts`. That is one `fetch` POST to
`/api/tasks-update` with a JSON body and the session cookie attached.

On the server, `api/[...path].js` on Vercel passes every `/api/*` request into the Express app in
`server/app.js`. The route handler does four things in order:

1. `currentUser(req)` reads the session cookie, hashes the token, and looks it up in `sessions` joined
   to `users`. No user means a 401 and nothing else happens.
2. It loads the task with `SELECT * FROM todos WHERE id = $1`.
3. It runs the privilege check (below).
4. It writes the change with a parameterised `UPDATE`, writes a row to `activity`, and returns the
   whole refreshed board, so the page never has to guess what changed.

The React side just replaces its state with that response. One request in, one source of truth back.

## 2. How the privilege check works

The rule is three lines in `server/app.js`, and it is the same shape in every route that changes
something:

```js
const isAdmin = me.role === 'admin';
const ownsIt = todo.created_by === me.id || todo.assigned_to === me.id;
if (!isAdmin && !ownsIt) return res.status(403).json({ error: '...' });
```

- The role comes from the database row the session points at, never from anything the browser sends.
- "Owns it" means created it or it is assigned to them.
- Assignment itself is admin-only: `if ('assigned_to' in req.body && !isAdmin) return 403`.
- The people routes start with `if (me.role !== 'admin') return 403`.
- Members are not even sent the activity log: `loadWorkspace` sets `activity` to `null` for them.

So the UI hides buttons for tidiness, and the server refuses regardless. If you open devtools as the
member and post to `/api/people-update` yourself, you get 403.

## 3. Three questions you will probably get

**"How do you stop a normal user from just calling the admin API?"**
The check is server-side and the role comes from the session's user row in the database, not from the
request body or a header. The browser can send anything; the server only trusts the cookie, and the
cookie is an httpOnly random token stored as a hash, so it cannot be forged or read by JavaScript.

**"Why does the member still see the admin's tasks?"**
Because the list is deliberately global, that was the brief. Everyone sees every task. What changes by
role is what you can do to them: a member can complete their own or assigned work but cannot edit,
delete or reassign someone else's, and cannot manage people.

**"How are passwords stored?"**
`crypto.scryptSync(password, salt, 64)` with a random 16-byte salt per user, stored as hex. Login
re-hashes the attempt with the stored salt and compares with `crypto.timingSafeEqual`. Plain passwords
are never stored or logged.

**If they ask why the endpoints are POST with the id in the body:** Vercel's file routing only sends
one-segment `/api/*` paths to the Express function reliably, so `tasks-update` and `tasks-delete` take
the id in the JSON body instead of `/api/tasks/3`. Same handler, same checks, one less piece of routing
to explain.

**If they ask what you would do next:** per-user task lists, real-time updates over websockets, and
moving the assignment to a small middleware so every route cannot forget it.
