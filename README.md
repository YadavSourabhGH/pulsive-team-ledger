# Pulsive Team Ledger

A shared to-do list for a small team, with a per-person permission system: every right is a switch an
admin ticks, and the server enforces each one.
Live: https://pulsive-ledger.vercel.app

Built for the Pulsive Technocraft full stack internship assignment: a global todo app with a
privileges-based user manager, two users to start, one with privileges and one without.

## Stack

- **React + TypeScript** front end (Vite), one page, no UI library.
- **Express** API, plain route handlers, no framework on top.
- **Postgres** for storage, `pg` with parameterised queries.
- Deployed on **Vercel**: the React build is served statically, `api/[...path].js` hands every
  `/api/*` request to the Express app.

## The two accounts

| Who | Email | Password | Switches |
| --- | --- | --- | --- |
| Aarav Menon | aarav@pulsive.app | admin-2026 | everything, including admin |
| Neha Kulkarni | neha@pulsive.app | member-2026 | add a task, edit own, complete own |

Both are one tap on the sign-in screen, so a reviewer can flip between them. Change these before real use.

## The switches

Nine of them, per person, stored in `users.permissions`:

| Switch | What it allows |
| --- | --- |
| `add` | Add a task to the shared list |
| `editOwn` | Edit tasks they created or that are assigned to them |
| `editAny` | Edit anyone's task |
| `deleteOwn` | Delete their own tasks |
| `deleteAny` | Delete anyone's task |
| `assign` | Assign a task to someone |
| `complete` | Tick a task off (their own, or anyone's if they also hold `editAny`) |
| `viewActivity` | Read the activity log |
| `admin` | Add or remove people and change anyone's privileges |

There is no role column. An admin is a person with the `admin` switch on. Every switch is checked in the
Express route against the database row the session points at, so a hand-made request without the
switch gets a 403. The server also refuses to let an admin remove their own `admin` switch, pause their
own account, or hand out a switch they do not hold themselves.

## Run it locally

```bash
npm install
cp .env.example .env        # put a Postgres connection string in DATABASE_URL
npm run seed                # creates the tables and the two demo accounts
npm run server              # API on http://localhost:3001
npm run dev                 # React on http://localhost:5173 (proxies /api to 3001)
```

## Deploy

```bash
npm run build
vercel deploy --prod
```

Set `DATABASE_URL` in the project's environment variables. `npm run seed` is safe to run more than
once: it creates tables if they are missing and only adds demo data to an empty database.

## API

| Method | Path | Who | What |
| --- | --- | --- | --- |
| POST | `/api/login` | anyone | Sign in, sets an httpOnly session cookie |
| POST | `/api/logout` | signed in | Ends the session |
| GET | `/api/me` | anyone | Who am I |
| GET | `/api/board` | signed in | Me, tasks, people, activity (admins only) |
| POST | `/api/tasks` | signed in | Add a task |
| POST | `/api/tasks-update` | `editOwn` / `editAny` / `complete` / `assign` | Change a task |
| POST | `/api/tasks-delete` | `deleteOwn` / `deleteAny` | Delete a task |
| POST | `/api/people` | `admin` | Add a person, with their switches |
| POST | `/api/people-update` | `admin` | Change someone's switches, pause, rename |

Ids travel in the request body (`{"id": 3, "status": "done"}`). The paths stay one segment deep so
Vercel's routing sends every one of them to the same Express function without extra rewrites.

## Files

```
api/[...path].js     Vercel entry: hands /api/* to Express
server/app.js        the routes, and the privilege checks inside them
server/auth.js       password hashing (scrypt), sessions, cookies
server/permissions.js the nine switches and the checks every route uses
server/permissions.js the nine switches and the checks every route uses
server/db.js         the Postgres pool
server/seed.js       tables plus demo data
src/App.tsx          the ledger screen
src/Login.tsx        sign in, plus the two reviewer buttons
src/api.ts           fetch wrapper, one function per endpoint
src/styles.css       the whole look
```

## Tables

`users` (with a `permissions` JSON column), `todos`, `sessions`, `activity`. Passwords are stored as
scrypt hashes with a per-user salt.
Session tokens are random, stored as SHA-256 hashes, and sent in an httpOnly cookie.
