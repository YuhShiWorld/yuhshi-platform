// YuhSpace (MVP2 5.5, owner 2026-12-16; registers/spaces.v1.json): communities with four access models and eight roles.
import spacesRegister from '../../../registers/spaces.v1.json';

export const spaces = spacesRegister;

export type SpaceAccess = keyof typeof spacesRegister.access;
export type SpaceRole = (typeof spacesRegister.roles)[number];
export type SpaceType = (typeof spacesRegister.types)[number];
export type SpaceAction = keyof typeof spacesRegister.permissions;

/** Higher is more: founder 8 down to guest 1. */
export function rank(role: SpaceRole): number {
  return spacesRegister.roles.length - spacesRegister.roles.indexOf(role);
}

/** The least role an action needs in a space of this access model. */
export function needs(action: SpaceAction, access: SpaceAccess): SpaceRole {
  const p = spacesRegister.permissions[action];
  return (p === 'access.posting' ? spacesRegister.access[access].posting : p) as SpaceRole;
}

/** Whether someone with this role (or none) may do this in a space of this access model. */
export function can(role: SpaceRole | null, action: SpaceAction, access: SpaceAccess): boolean {
  return role !== null && rank(role) >= rank(needs(action, access));
}

/**
 * Whether someone may give another person a role: only administrators and above; never a role at or above their
 * own (an owner hands on ownership by giving "owner", and becomes an administrator); the founder role is never given.
 */
export function canGive(giver: SpaceRole, from: SpaceRole, to: SpaceRole): boolean {
  if (to === 'founder' || from === 'founder' || from === 'owner') return false;
  if (!can(giver, 'manage', 'open')) return false;
  if (to === 'owner') return giver === 'owner' || giver === 'founder';
  return rank(giver) > rank(from) && rank(giver) > rank(to);
}

/** Everything this role may do in a space of this access model, for screens that show or hide tools. */
export function allowed(role: SpaceRole | null, access: SpaceAccess): Record<SpaceAction, boolean> {
  const out = {} as Record<SpaceAction, boolean>;
  for (const a of Object.keys(spacesRegister.permissions) as SpaceAction[]) out[a] = can(role, a, access);
  return out;
}
