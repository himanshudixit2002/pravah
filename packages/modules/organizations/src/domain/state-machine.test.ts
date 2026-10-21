import { describe, expect, it } from 'vitest';
import { closureStatusMachine } from './closure-request';
import { inviteStatusMachine } from './invite';
import { membershipStatusMachine } from './membership';
import { organizationStatusMachine } from './organization-status';
import { defineStateMachine } from './state-machine';
import { verificationStatusMachine } from './verification-request';

describe('defineStateMachine', () => {
  const machine = defineStateMachine<'a' | 'b' | 'c', 'go' | 'stop'>({
    a: { go: 'b' },
    b: { go: 'c', stop: 'a' },
    c: {},
  });

  it('transitions along the table and rejects the rest', () => {
    expect(machine.states).toEqual(['a', 'b', 'c']);
    expect(machine.transition('a', 'go')).toEqual({ ok: true, value: 'b' });
    expect(machine.canTransition('b', 'stop')).toBe(true);
    expect(machine.canTransition('a', 'stop')).toBe(false);
    const bad = machine.transition('c', 'go');
    expect(!bad.ok && bad.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(!bad.ok && bad.error.details).toEqual({ from: 'c', event: 'go' });
    expect(machine.isTerminal('c')).toBe(true);
    expect(machine.isTerminal('a')).toBe(false);
  });
});

describe('organization status machine', () => {
  it('onboarding -> active -> suspended -> active, anything -> closed, closed is terminal', () => {
    expect(organizationStatusMachine.transition('onboarding', 'activate')).toEqual({
      ok: true,
      value: 'active',
    });
    expect(organizationStatusMachine.transition('active', 'suspend')).toEqual({
      ok: true,
      value: 'suspended',
    });
    expect(organizationStatusMachine.transition('suspended', 'reactivate')).toEqual({
      ok: true,
      value: 'active',
    });
    for (const from of ['onboarding', 'active', 'suspended'] as const) {
      expect(organizationStatusMachine.transition(from, 'close')).toEqual({
        ok: true,
        value: 'closed',
      });
    }
    expect(organizationStatusMachine.canTransition('onboarding', 'suspend')).toBe(false);
    expect(organizationStatusMachine.canTransition('active', 'activate')).toBe(false);
    expect(organizationStatusMachine.canTransition('suspended', 'suspend')).toBe(false);
    expect(organizationStatusMachine.isTerminal('closed')).toBe(true);
  });
});

describe('membership, invite, verification and closure machines', () => {
  it('membership: invited -> active <-> suspended', () => {
    expect(membershipStatusMachine.transition('invited', 'activate')).toEqual({
      ok: true,
      value: 'active',
    });
    expect(membershipStatusMachine.transition('active', 'suspend')).toEqual({
      ok: true,
      value: 'suspended',
    });
    expect(membershipStatusMachine.transition('suspended', 'reactivate')).toEqual({
      ok: true,
      value: 'active',
    });
    expect(membershipStatusMachine.canTransition('active', 'activate')).toBe(false);
    expect(membershipStatusMachine.canTransition('invited', 'suspend')).toBe(false);
  });

  it('invite: pending -> accepted | expired | revoked, all terminal', () => {
    expect(inviteStatusMachine.transition('pending', 'accept')).toEqual({
      ok: true,
      value: 'accepted',
    });
    expect(inviteStatusMachine.transition('pending', 'expire')).toEqual({
      ok: true,
      value: 'expired',
    });
    expect(inviteStatusMachine.transition('pending', 'revoke')).toEqual({
      ok: true,
      value: 'revoked',
    });
    for (const s of ['accepted', 'expired', 'revoked'] as const) {
      expect(inviteStatusMachine.isTerminal(s)).toBe(true);
    }
  });

  it('verification: pending -> approved | rejected; closure: pending -> completed | cancelled', () => {
    expect(verificationStatusMachine.transition('pending', 'approved')).toEqual({
      ok: true,
      value: 'approved',
    });
    expect(verificationStatusMachine.transition('pending', 'rejected')).toEqual({
      ok: true,
      value: 'rejected',
    });
    expect(verificationStatusMachine.canTransition('approved', 'rejected')).toBe(false);
    expect(closureStatusMachine.transition('pending', 'complete')).toEqual({
      ok: true,
      value: 'completed',
    });
    expect(closureStatusMachine.transition('pending', 'cancel')).toEqual({
      ok: true,
      value: 'cancelled',
    });
    expect(closureStatusMachine.canTransition('completed', 'cancel')).toBe(false);
  });
});
