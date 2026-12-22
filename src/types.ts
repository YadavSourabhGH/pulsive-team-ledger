export type Role = 'admin' | 'member';

export interface Me {
  id: number;
  name: string;
  email: string;
  role: Role;
}

export interface Member {
  id: number;
  name: string;
  email?: string;
  role: Role;
  active: boolean;
  open_count: number;
}

export interface Todo {
  id: number;
  title: string;
  notes: string;
  status: 'open' | 'done';
  priority: 'high' | 'normal' | 'low';
  due_date: string | null;
  created_by: number;
  created_by_name: string | null;
  assigned_to: number | null;
  assigned_to_name: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface ActivityRow {
  id: number;
  actor_name: string;
  action: string;
  target: string | null;
  detail: string | null;
  created_at: string;
}

export interface Capabilities {
  canManageUsers: boolean;
  canDeleteAny: boolean;
  canAssign: boolean;
  canReadActivity: boolean;
}

export interface Bootstrap {
  me: Me;
  todos: Todo[];
  members: Member[];
  activity: ActivityRow[] | null;
  capabilities: Capabilities;
}
