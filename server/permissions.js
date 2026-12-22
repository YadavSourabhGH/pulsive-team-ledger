// Every switch a person can hold. "Admin" is one of them, not a separate kind
// of account: whoever holds it can add people and change anyone's privileges.
//
// Edit and delete are split into own and anyone because that is the difference
// that matters in practice.
export const DEFAULT_PERMISSIONS = {
  add: false,
  editOwn: false,
  editAny: false,
  deleteOwn: false,
  deleteAny: false,
  assign: false,
  complete: false,
  viewActivity: false,
  admin: false,
};

const FLAGS = [
  'add',
  'editOwn',
  'editAny',
  'deleteOwn',
  'deleteAny',
  'assign',
  'complete',
  'viewActivity',
  'admin',
];

export function permissionsOf(user) {
  const stored = user?.permissions && typeof user.permissions === 'object' ? user.permissions : {};
  const clean = { ...DEFAULT_PERMISSIONS };
  for (const key of FLAGS) {
    if (typeof stored[key] === 'boolean') clean[key] = stored[key];
  }
  return clean;
}

export function normalisePermissions(input, current) {
  const next = { ...permissionsOf(current) };
  if (!input || typeof input !== 'object') return next;
  for (const key of FLAGS) {
    if (typeof input[key] === 'boolean') next[key] = input[key];
  }
  return next;
}

export function ownsTask(user, todo) {
  return todo.created_by === user.id || todo.assigned_to === user.id;
}

// The checks every route uses. The switches come from the user row the session
// points at, never from the request.
export function canEdit(user, todo) {
  const p = permissionsOf(user);
  return p.editAny || (p.editOwn && ownsTask(user, todo));
}

export function canDelete(user, todo) {
  const p = permissionsOf(user);
  return p.deleteAny || (p.deleteOwn && ownsTask(user, todo));
}

// Ticking a task off needs the complete switch, and the same own-or-any logic:
// your own tasks, or anyone's if you also hold edit-anyone.
export function canComplete(user, todo) {
  const p = permissionsOf(user);
  return p.complete && (p.editAny || ownsTask(user, todo));
}

export function can(user, action) {
  return permissionsOf(user)[action] === true;
}
