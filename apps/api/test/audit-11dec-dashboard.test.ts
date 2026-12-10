import { describe, it, expect } from 'vitest';
import { canEditMemberHr, canClearWarning, canDecideOwnLeave } from '../src/domain/staffGuards.js';

// Audit 11 Dec: a manager can't change her own HR record or the owner's.
describe('canEditMemberHr', () => {
  const marsha = { id: 'm1', role: 'manager' };
  it('owner can edit anyone', () => {
    expect(canEditMemberHr({ id: 'o1', role: 'owner' }, 'm1', false)).toBe(true);
    expect(canEditMemberHr({ id: 'o1', role: 'owner' }, 'o1', true)).toBe(true);
  });
  it('manager can edit other staff', () => expect(canEditMemberHr(marsha, 'e1', false)).toBe(true));
  it('manager cannot edit herself', () => expect(canEditMemberHr(marsha, 'm1', false)).toBe(false));
  it('manager cannot edit the owner', () => expect(canEditMemberHr(marsha, 'o1', true)).toBe(false));
  it('employee cannot edit anyone', () => expect(canEditMemberHr({ id: 'e1', role: 'employee' }, 'e2', false)).toBe(false));
});

describe('canClearWarning', () => {
  it('only the owner clears a warning the owner gave', () => {
    expect(canClearWarning({ role: 'manager' }, 'owner', ['Sheem'])).toBe(false);
    expect(canClearWarning({ role: 'manager' }, 'Sheem', ['Sheem'])).toBe(false);
    expect(canClearWarning({ role: 'owner' }, 'Sheem', ['Sheem'])).toBe(true);
  });
  it('a manager can clear her own warning on staff', () => {
    expect(canClearWarning({ role: 'manager' }, 'Marsha', ['Sheem'])).toBe(true);
  });
});

describe('canDecideOwnLeave', () => {
  it('a manager cannot decide her own leave', () => {
    expect(canDecideOwnLeave({ id: 'm1', role: 'manager' }, 'm1')).toBe(false);
    expect(canDecideOwnLeave({ id: 'm1', role: 'manager' }, 'e1')).toBe(true);
    expect(canDecideOwnLeave({ id: 'o1', role: 'owner' }, 'o1')).toBe(true);
  });
});
