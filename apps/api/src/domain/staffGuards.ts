/**
 * Who may change someone's HR record (audit 11 Dec).
 *
 * A manager runs the team, but she must never act on her OWN record (start
 * date, prior leave used, HR note, warnings, leave approval) or on the
 * owner's. Those decisions belong to the owner.
 */
export type Caller = { id?: string | null; role?: string | null };

/** Can `caller` change HR data (profile HR fields, warnings) of `targetId`? */
export function canEditMemberHr(caller: Caller, targetId: string, targetIsOwner: boolean): boolean {
  if (caller.role === 'owner') return true;
  if (caller.role !== 'manager') return false;
  if (caller.id && caller.id === targetId) return false; // not her own record
  if (targetIsOwner) return false;                       // never the owner's
  return true;
}

/** A warning the owner gave can only be cleared by the owner. */
export function canClearWarning(caller: Caller, createdBy: string | null | undefined, ownerNames: string[]): boolean {
  if (caller.role === 'owner') return true;
  const by = String(createdBy ?? '').trim().toLowerCase();
  if (!by) return true;
  if (by === 'owner') return false;
  return !ownerNames.some((n) => String(n ?? '').trim().toLowerCase() === by);
}

/** Only the owner decides a manager's own leave request. */
export function canDecideOwnLeave(caller: Caller, requestMemberId: string | null | undefined): boolean {
  if (caller.role === 'owner') return true;
  return !(caller.id && requestMemberId && caller.id === requestMemberId);
}
