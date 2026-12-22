import type { Bootstrap, Me, Permissions } from './types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    ...init,
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new ApiError(payload?.error || 'That request did not go through.', response.status);
  }
  return payload as T;
}

export const api = {
  me: () => request<{ me: Me | null }>('/api/me'),
  login: (email: string, password: string) =>
    request<{ me: Me }>('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => request<{ ok: boolean }>('/api/logout', { method: 'POST' }),
  board: () => request<Bootstrap>('/api/board'),
  addTask: (title: string) => request<Bootstrap>('/api/tasks', { method: 'POST', body: JSON.stringify({ title }) }),
  updateTask: (id: number, patch: Record<string, unknown>) =>
    request<Bootstrap>('/api/tasks-update', { method: 'POST', body: JSON.stringify({ id, ...patch }) }),
  deleteTask: (id: number) =>
    request<Bootstrap>('/api/tasks-delete', { method: 'POST', body: JSON.stringify({ id }) }),
  addPerson: (payload: { name: string; email: string; password: string; permissions: Permissions }) =>
    request<Bootstrap>('/api/people', { method: 'POST', body: JSON.stringify(payload) }),
  removePerson: (id: number) =>
    request<Bootstrap>('/api/people-remove', { method: 'POST', body: JSON.stringify({ id }) }),
  updatePerson: (id: number, patch: Record<string, unknown>) =>
    request<Bootstrap>('/api/people-update', { method: 'POST', body: JSON.stringify({ id, ...patch }) }),
};
