export interface Permissions {
  add: boolean;
  editOwn: boolean;
  editAny: boolean;
  deleteOwn: boolean;
  deleteAny: boolean;
  assign: boolean;
  complete: boolean;
  viewActivity: boolean;
  admin: boolean;
}

export interface Me {
  id: number;
  name: string;
  email: string;
  permissions: Permissions;
}

export interface Person {
  id: number;
  name: string;
  email: string;
  active: boolean;
  open_count: number;
  permissions: Permissions;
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
  can_edit: boolean;
  can_delete: boolean;
  can_complete: boolean;
}

export interface ActivityRow {
  id: number;
  actor_name: string;
  action: string;
  target: string | null;
  detail: string | null;
  created_at: string;
}

export interface Bootstrap {
  me: Me;
  todos: Todo[];
  people: Person[] | null;
  activity: ActivityRow[] | null;
}
