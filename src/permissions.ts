import type { Permissions } from './types';

export const EMPTY_PERMISSIONS: Permissions = {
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

// The switches, grouped the way the panel shows them. Keeping the list here
// means the panel and the summary cannot drift apart.
export const SWITCH_GROUPS: { group: string; switches: { key: keyof Permissions; label: string }[] }[] = [
  {
    group: 'Tasks',
    switches: [
      { key: 'add', label: 'Add a task' },
      { key: 'editOwn', label: 'Edit own tasks' },
      { key: 'editAny', label: 'Edit anyone\u2019s task' },
      { key: 'deleteOwn', label: 'Delete own tasks' },
      { key: 'deleteAny', label: 'Delete anyone\u2019s task' },
      { key: 'assign', label: 'Assign a task to someone' },
      { key: 'complete', label: 'Complete a task' },
    ],
  },
  {
    group: 'Oversight',
    switches: [{ key: 'viewActivity', label: 'See the activity log' }],
  },
  {
    group: 'Admin',
    switches: [{ key: 'admin', label: 'Admin: people and everyone\u2019s privileges' }],
  },
];

// One plain sentence, so the panel reads at a glance instead of asking someone
// to parse nine switches.
export function summary(permissions: Permissions | undefined): string {
  if (!permissions) return 'no access set';
  const parts: string[] = [];
  if (permissions.add) parts.push('adds tasks');
  if (permissions.editAny) parts.push('edits any task');
  else if (permissions.editOwn) parts.push('edits own');
  if (permissions.deleteAny) parts.push('deletes any task');
  else if (permissions.deleteOwn) parts.push('deletes own');
  if (permissions.assign) parts.push('assigns work');
  if (permissions.complete) parts.push('completes tasks');
  if (permissions.viewActivity) parts.push('reads the log');
  if (permissions.admin) parts.push('admin');
  if (parts.length === 0) return 'view only';
  return parts.join(' \u00b7 ');
}
