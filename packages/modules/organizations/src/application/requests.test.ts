import { beforeEach, describe, expect, it } from 'vitest';
import { createOrganizationsTestKit, type OrganizationsTestKit } from '../infrastructure/test-kit';

const FILE = '55555555-5555-4555-8555-555555555555';
const FILE2 = '66666666-6666-4666-8666-666666666666';

describe('verification requests', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('creates one pending request at a time and publishes VerificationRequested', async () => {
    const org = await kit.seedOrganization();
    kit.bus.clear();
    const request = kit.module.useCases.requestVerification;
    const created = await request.execute(
      { documentFileIds: [FILE, FILE2], notes: 'GST certificate' },
      org.ownerCtx,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value).toMatchObject({
      status: 'pending',
      documentFileIds: [FILE, FILE2],
      requestedBy: org.ownerUserId,
    });
    expect(kit.bus.ofName('VerificationRequested')[0]?.payload).toEqual({
      organizationId: org.organizationId,
      requestId: created.value.id,
      requestedAt: kit.clock.now().toISOString(),
    });
    const again = await request.execute({ documentFileIds: [FILE] }, org.ownerCtx);
    expect(!again.ok && again.error.code).toBe('ORG_VERIFICATION_PENDING');
    const empty = await request.execute({ documentFileIds: [] }, org.ownerCtx);
    expect(!empty.ok && empty.error.code).toBe('VALIDATION_FAILED');
    const viewer = kit.memberContext(org.organizationId, kit.newUser(), ['team.view']);
    const forbidden = await request.execute({ documentFileIds: [FILE] }, viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });

  it('is refused once the organization is verified', async () => {
    const org = await kit.seedOrganization();
    const row = kit.db.organizations.get(org.organizationId);
    if (!row) throw new Error('setup');
    kit.db.organizations.set(org.organizationId, { ...row, verifiedAt: kit.clock.now() });
    const refused = await kit.module.useCases.requestVerification.execute(
      { documentFileIds: [FILE] },
      org.ownerCtx,
    );
    expect(!refused.ok && refused.error.code).toBe('ORG_ALREADY_VERIFIED');
  });
});

describe('closure requests', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
  });

  it('requests, cancels and completes closure', async () => {
    const org = await kit.seedOrganization();
    const request = kit.module.useCases.requestClosure;
    const wrongSlug = await request.execute({ confirmSlug: 'other' }, org.ownerCtx);
    expect(!wrongSlug.ok && wrongSlug.error.code).toBe('VALIDATION_FAILED');
    const requested = await request.execute({ confirmSlug: org.slug.toUpperCase() }, org.ownerCtx);
    expect(requested.ok).toBe(true);
    if (!requested.ok) return;
    expect(requested.value.status).toBe('pending');
    expect(requested.value.scheduledFor).toBe('2026-05-01T09:00:00.000Z');
    expect(kit.db.organizations.get(org.organizationId)?.closureRequestedAt).toEqual(
      kit.clock.now(),
    );
    const again = await request.execute({ confirmSlug: org.slug }, org.ownerCtx);
    expect(!again.ok && again.error.code).toBe('ORG_CLOSURE_ALREADY_REQUESTED');
    const admin = kit.memberContext(org.organizationId, kit.newUser(), ['organization.manage']);
    const forbidden = await request.execute({ confirmSlug: org.slug }, admin);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');

    const cancelled = await kit.module.useCases.cancelClosure.execute({}, org.ownerCtx);
    expect(cancelled.ok && cancelled.value.status).toBe('cancelled');
    expect(kit.db.organizations.get(org.organizationId)?.closureRequestedAt).toBeNull();
    const nothing = await kit.module.useCases.cancelClosure.execute({}, org.ownerCtx);
    expect(!nothing.ok && nothing.error.code).toBe('ORG_CLOSURE_NOT_FOUND');

    const second = await request.execute({ confirmSlug: org.slug }, org.ownerCtx);
    if (!second.ok) throw new Error('setup');
    const notAdmin = await kit.module.useCases.completeClosure.execute(
      { requestId: second.value.id, exportFileId: FILE },
      org.ownerCtx,
    );
    expect(!notAdmin.ok && notAdmin.error.code).toBe('FORBIDDEN');
    const completed = await kit.module.useCases.completeClosure.execute(
      { requestId: second.value.id, exportFileId: FILE },
      kit.platformAdminContext(),
    );
    expect(completed.ok && completed.value).toMatchObject({
      status: 'completed',
      exportFileId: FILE,
    });
    expect(kit.db.organizations.get(org.organizationId)?.status).toBe('closed');
    const closedAgain = await request.execute({ confirmSlug: org.slug }, org.ownerCtx);
    expect(!closedAgain.ok && closedAgain.error.code).toBe('ORG_CLOSED');
    const twice = await kit.module.useCases.completeClosure.execute(
      { requestId: second.value.id, exportFileId: FILE },
      kit.platformAdminContext(),
    );
    expect(!twice.ok && twice.error.code).toBe('INVALID_STATE_TRANSITION');
    const missing = await kit.module.useCases.completeClosure.execute(
      { requestId: FILE, exportFileId: FILE },
      kit.platformAdminContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ORG_CLOSURE_NOT_FOUND');
    expect(kit.bus.published.map((e) => e.name)).toEqual(['OrganizationCreated', 'BranchCreated']);
  });
});
