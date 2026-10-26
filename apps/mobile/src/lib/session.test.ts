import { type AuthSessionDto } from '@pravah/identity-access';
import { FixedClock, MemoryLogger, SequentialIdGenerator, asId } from '@pravah/kernel';
import { assuranceLevel, createActorContext, statusForSession, toAuthSession } from './session';

const USER = '11111111-1111-4111-8111-111111111111';
const ORG = '22222222-2222-4222-8222-222222222222';

function jwt(claims: Record<string, unknown>): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encode({ alg: 'HS256' })}.${encode(claims)}.signature`;
}

function session(aal: string, mfaEnrolled: boolean): AuthSessionDto {
  return {
    sessionId: 's1',
    accessToken: jwt({ aal, session_id: 's1' }),
    refreshToken: 'r1',
    expiresAt: '2026-10-26T10:00:00.000Z',
    user: {
      id: USER,
      email: null,
      phone: '+919876543210',
      emailVerifiedAt: null,
      phoneVerifiedAt: '2026-10-01T00:00:00.000Z',
      mfaEnrolled,
    },
  };
}

describe('session status', () => {
  it('routes by session and assurance level', () => {
    expect(statusForSession(null)).toBe('signedOut');
    expect(statusForSession(session('aal1', false))).toBe('signedIn');
    expect(statusForSession(session('aal1', true))).toBe('needsTwoFactor');
    expect(statusForSession(session('aal2', true))).toBe('signedIn');
  });

  it('reads the aal claim and tolerates malformed tokens', () => {
    expect(assuranceLevel(jwt({ aal: 'aal2' }))).toBe('aal2');
    expect(assuranceLevel('not-a-jwt')).toBeNull();
  });

  it('maps the DTO to the domain session', () => {
    const domain = toAuthSession(session('aal1', false));
    expect(domain.user.id).toBe(USER);
    expect(domain.expiresAt?.toISOString()).toBe('2026-10-26T10:00:00.000Z');
    expect(domain.user.phoneVerifiedAt?.toISOString()).toBe('2026-10-01T00:00:00.000Z');
  });
});

describe('createActorContext', () => {
  const deps = {
    clock: new FixedClock(new Date('2026-10-26T09:00:00Z')),
    logger: new MemoryLogger(),
    ids: new SequentialIdGenerator(),
  };

  it('is anonymous without a session and personal without a membership', () => {
    expect(createActorContext(deps, { session: null, membership: null }).actorId).toBeNull();
    const personal = createActorContext(deps, {
      session: session('aal1', false),
      membership: null,
    });
    expect(personal.actorId).toBe(USER);
    expect(personal.organizationId).toBeNull();
  });

  it('carries the organization, permissions and a fresh correlation id in business mode', () => {
    const membership = {
      organizationId: asId<'OrganizationId'>(ORG),
      roleKey: 'cashier',
      permissions: ['invoice.create', 'product.view'],
      branchIds: null,
      status: 'active' as const,
    };
    const first = createActorContext(deps, { session: session('aal1', false), membership });
    const second = createActorContext(deps, { session: session('aal1', false), membership });

    expect(first.organizationId).toBe(ORG);
    expect(first.permissions).toEqual(new Set(['invoice.create', 'product.view']));
    expect(first.correlationId).not.toBe(second.correlationId);
  });
});
