import crypto from 'node:crypto';
import { query } from './db.js';
import { permissionsOf } from './permissions.js';

export const SESSION_COOKIE = 'pl_session';
const SESSION_DAYS = 7;

export function makeSalt() {
  return crypto.randomBytes(16).toString('hex');
}

export function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function passwordMatches(password, user) {
  const attempt = Buffer.from(hashPassword(password, user.password_salt), 'hex');
  const stored = Buffer.from(user.password_hash, 'hex');
  return attempt.length === stored.length && crypto.timingSafeEqual(attempt, stored);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

export function setSessionCookie(res, token, maxAgeSeconds) {
  const bits = [
    `${SESSION_COOKIE}=${token}`,
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  res.setHeader('Set-Cookie', bits.join('; '));
}

export async function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
    hashToken(token),
    userId,
    expiresAt,
  ]);
  setSessionCookie(res, token, SESSION_DAYS * 24 * 60 * 60);
  return token;
}

export async function endSession(req, res) {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) {
    await query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  }
  setSessionCookie(res, '', 0);
}

// Returns the signed-in user with their permission set, or null. Every route
// calls this and then asks `can(user, action, task)` about the specific action.
export async function currentUser(req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;

  const result = await query(
    `SELECT u.id, u.name, u.email, u.active, u.permissions, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1`,
    [hashToken(token)],
  );

  const row = result.rows[0];
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    return null;
  }
  if (!row.active) return null;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    permissions: permissionsOf(row),
  };
}
