# Pulsive Team Ledger

A shared to-do list for a small team, with a user manager where privileges change what you can do.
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

| Who | Email | Password | Role |
| --- | --- | --- | --- |
| Aarav Menon | aarav@pulsive.app | admin-2026 | admin (privileged) |
| Neha Kulkarni | neha@pulsive.app | member-2026 | member (no privileges) |

Both are one tap on the sign-in screen, so a reviewer can flip between them and see the difference.
Change these before real use.

## What each role can do

| Action | Admin | Member |
| --- | --- | --- |
| See and add to the shared list | yes | yes |
| Complete or edit own / assigned tasks | yes | yes |
| Edit or delete someone else's task | yes | no (403) |
| Assign work to people | yes | no (403) |
| Add people, change roles, pause accounts | yes | no (403) |
| Read the activity log | yes | no (not sent to the browser) |

The server enforces every row of that table. Hiding a button is not the check.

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
| POST | `/api/tasks-update` | owner / assignee / admin | Change status, title, notes, priority, due date, assignee |
| POST | `/api/tasks-delete` | owner / assignee / admin | Delete a task |
| POST | `/api/people` | admin | Add a person |
| POST | `/api/people-update` | admin | Change role, pause, rename |

Ids travel in the request body (`{"id": 3, "status": "done"}`). The paths stay one segment deep so
Vercel's routing sends every one of them to the same Express function without extra rewrites.

## Files

```
api/[...path].js     Vercel entry: hands /api/* to Express
server/app.js        the routes, and the privilege checks inside them
server/auth.js       password hashing (scrypt), sessions, cookies
server/db.js         the Postgres pool
server/seed.js       tables plus demo data
src/App.tsx          the ledger screen
src/Login.tsx        sign in, plus the two reviewer buttons
src/api.ts           fetch wrapper, one function per endpoint
src/styles.css       the whole look
```

## Tables

`users`, `todos`, `sessions`, `activity`. Passwords are stored as scrypt hashes with a per-user salt.
Session tokens are random, stored as SHA-256 hashes, and sent in an httpOnly cookie.
