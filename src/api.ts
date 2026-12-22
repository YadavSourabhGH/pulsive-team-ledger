import type { Bootstrap, Me } from './types';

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
  bootstrap: () => request<Bootstrap>('/api/board'),
  addTodo: (title: string) => request<Bootstrap>('/api/tasks', { method: 'POST', body: JSON.stringify({ title }) }),
  updateTodo: (id: number, patch: Record<string, unknown>) =>
    request<Bootstrap>('/api/tasks-update', { method: 'POST', body: JSON.stringify({ id, ...patch }) }),
  deleteTodo: (id: number) =>
    request<Bootstrap>('/api/tasks-delete', { method: 'POST', body: JSON.stringify({ id }) }),
  addUser: (payload: { name: string; email: string; password: string; role: string }) =>
    request<Bootstrap>('/api/people', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (id: number, patch: Record<string, unknown>) =>
    request<Bootstrap>('/api/people-update', { method: 'POST', body: JSON.stringify({ id, ...patch }) }),
};
