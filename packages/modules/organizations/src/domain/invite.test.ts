import { asId, type OrganizationId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Invite, type NewInvite } from './invite';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
const INVITER = asId<'UserId'>('22222222-2222-4222-8222-222222222222') as UserId;
const JOINER = asId<'UserId'>('33333333-3333-4333-8333-333333333333') as UserId;
const NOW = new Date('2026-04-01T09:00:00.000Z');
const TOKEN = 't'.repeat(48);

function input(overrides: Partial<NewInvite> = {}): NewInvite {
  return {
    id: 'i1',
    organizationId: ORG,
    email: ' New.Hire@Example.com ',
    roleId: 'r',
    roleKey: 'cashier',
    branchIds: null,
    token: TOKEN,
    invitedBy: INVITER,
    now: NOW,
    ...overrides,
  };
}

describe('Invite', () => {
  it('normalizes contacts, sets expiry and records MemberInvited', () => {
    const r = Invite.create(input({ phone: '98765 43210' }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.props.email).toBe('new.hire@example.com');
    expect(r.value.props.phone).toBe('+919876543210');
    expect(r.value.props.expiresAt.toISOString()).toBe('2026-04-08T09:00:00.000Z');
    expect(r.value.pullEvents()).toEqual([
      {
        name: 'MemberInvited',
        payload: {
          organizationId: ORG,
          inviteId: 'i1',
          email: 'new.hire@example.com',
          phone: '+919876543210',
          roleKey: 'cashier',
          branchIds: null,
          invitedBy: INVITER,
          expiresAt: '2026-04-08T09:00:00.000Z',
          token: TOKEN,
        },
      },
    ]);
  });

  it('requires a valid email or phone', () => {
    const none = Invite.create(input({ email: null }));
    expect(!none.ok && none.error.code).toBe('ORG_INVITE_CONTACT_REQUIRED');
    expect(Invite.create(input({ email: 'not-an-email' })).ok).toBe(false);
    expect(Invite.create(input({ email: null, phone: '12' })).ok).toBe(false);
    expect(Invite.create(input({ email: null, phone: '9876543210', validityDays: 1 })).ok).toBe(
      true,
    );
  });

  it('accepts only the addressed user while pending and unexpired', () => {
    const r = Invite.create(input());
    if (!r.ok) throw new Error('setup');
    const invite = r.value;
    const contact = { email: 'new.hire@example.com', phone: null };
    expect(invite.isAddressedTo({ email: 'NEW.HIRE@example.com', phone: null })).toBe(true);
    expect(invite.isAddressedTo({ email: 'other@example.com', phone: null })).toBe(false);
    const stranger = invite.accept(JOINER, { email: 'other@example.com', phone: null }, NOW);
    expect(!stranger.ok && stranger.error.code).toBe('INVITE_NOT_FOR_USER');
    const late = invite.accept(JOINER, contact, new Date('2026-04-09T00:00:00Z'));
    expect(!late.ok && late.error.code).toBe('INVITE_INVALID');
    expect(invite.accept(JOINER, contact, NOW).ok).toBe(true);
    expect(invite.status).toBe('accepted');
    expect(invite.props.acceptedUserId).toBe(JOINER);
    const again = invite.accept(JOINER, contact, NOW);
    expect(!again.ok && again.error.code).toBe('INVITE_INVALID');
    expect(invite.revoke().ok).toBe(false);
  });

  it('revokes and expires pending invites', () => {
    const a = Invite.create(input());
    const b = Invite.create(input({ id: 'i2' }));
    if (!a.ok || !b.ok) throw new Error('setup');
    expect(a.value.revoke().ok).toBe(true);
    expect(a.value.status).toBe('revoked');
    expect(b.value.expire().ok).toBe(true);
    expect(b.value.expire().ok).toBe(false);
    expect(Invite.rehydrate(b.value.props).status).toBe('expired');
  });
});
