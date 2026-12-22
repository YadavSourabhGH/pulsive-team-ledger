# Pulsive Team Ledger — the one page to read before the call

Live: https://pulsive-ledger.vercel.app · Code: the repo linked in the chat

## What it is

A shared to-do list for a small team, and a permissions system where every right is a switch an
admin ticks per person. There are no roles: an admin is simply somebody with the admin switch on.

## 1. How a request flows

Ticking a task off calls `toggleTask` in `src/App.tsx`, which calls `api.updateTask(id, { status: 'done' })`
in `src/api.ts`. That is one `fetch` POST to `/api/tasks-update`, with a JSON body and the session cookie.

On the server, `api/[...path].js` on Vercel passes every `/api/*` request into the Express app in
`server/app.js`. The route does four things, in order:

1. `currentUser(req)` reads the session cookie, hashes the token, and looks it up in `sessions` joined to
   `users`. No user means a 401 and nothing else happens. It returns the person's switches with them.
2. It loads the task: `SELECT * FROM todos WHERE id = $1`.
3. It runs the permission check for the field being changed (below).
4. It writes with a parameterised `UPDATE`, adds a row to `activity`, and returns the whole refreshed
   board, so the page never guesses what changed.

## 2. How the permission check works

Nine switches live in the `users.permissions` JSON column:
`add, editOwn, editAny, deleteOwn, deleteAny, assign, complete, viewActivity, admin`.

`server/permissions.js` holds the whole rule in three small functions:

```js
export function canEdit(user, todo) {
  const p = permissionsOf(user);
  return p.editAny || (p.editOwn && ownsTask(user, todo));
}

export function canDelete(user, todo) { /* same shape, delete switches */ }

export function canComplete(user, todo) {
  const p = permissionsOf(user);
  return p.complete && (p.editAny || ownsTask(user, todo));
}
```

and `can(user, 'add')`, `can(user, 'assign')`, `can(user, 'viewActivity')`, `can(user, 'admin')` for the
rest. `ownsTask` is "they created it, or it is assigned to them".

Every route starts by loading the person from the session and asking one of those. The switches always
come from the database row the session points at, never from the request body, a header or the page.
The people routes start with `if (!can(me, 'admin')) return 403`, and the activity log is not even sent
to anyone without `viewActivity`.

The page also uses the switches, but only to decide what to draw: each task arrives with `can_edit`,
`can_complete` and `can_delete` already worked out by the server for that person. Hiding a button is
cosmetic; the 403 is the real boundary.

## 3. Three questions you will probably get

**"How do you stop a normal user from calling the admin API themselves?"**
The check is server-side and reads the person's switches from the database row their session points
at. The browser can send anything; the cookie is an httpOnly random token stored as a SHA-256 hash, so
it cannot be read or forged from the page. A request to `/api/people-update` from someone without
`admin` gets 403 before any query runs.

**"Why switches instead of roles?"**
Roles force every question into two buckets. Real teams need "can edit their own but not anyone
else's", which a role cannot say without inventing a third role. Switches say exactly that, and adding
a new capability later is one more boolean, not a migration of every role.

**"Why does completing have its own switch rather than counting as editing?"**
Because they are different decisions: a reviewer may be happy for someone to tick work off but not to
rewrite the title or the due date. Splitting them costs one boolean and removes an argument.

**"What stops an admin from locking everyone out?"**
The server refuses to let you remove your own admin switch, and refuses to let you pause your own
account. An admin also cannot hand out a switch they do not hold themselves.

**"How are passwords stored?"**
`crypto.scryptSync(password, salt, 64)` with a random 16-byte salt per person, compared with
`crypto.timingSafeEqual`. Plain passwords are never stored or logged.

**If they ask why the endpoints are POST with the id in the body:** Vercel's file routing only sends
one-segment `/api/*` paths to the Express function reliably; two-segment paths came back as its own 404.
So `tasks-update` and `tasks-delete` take the id in the JSON body. Same handler, same checks, one less
piece of routing to explain.

**If they ask what you would do next:** per-person task lists, real-time updates over websockets, and
moving the permission check into a small helper every route must call so a new route cannot forget it.
