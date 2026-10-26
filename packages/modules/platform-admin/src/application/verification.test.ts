import { EventDispatcher, InMemoryProcessedEventStore } from '@pravah/events';
import { describe, expect, it } from 'vitest';
import { type InMemoryDocumentUrlSigner } from '../infrastructure/gateways/document-url-signer';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';

function setup() {
  const bed = createPlatformAdminTestBed();
  const chai = bed.kit.business({ slug: 'chai-point', displayName: 'Chai Point' });
  const salon = bed.kit.business({ slug: 'glow-salon' });
  const first = bed.kit.verification({
    organizationId: chai.id,
    documentFileIds: [
      '11111111-0000-4000-8000-000000000001',
      '11111111-0000-4000-8000-000000000002',
    ],
  });
  bed.clock.advance(60_000);
  const second = bed.kit.verification({ organizationId: salon.id });
  return { bed, chai, salon, first, second };
}

describe('ListVerificationQueue', () => {
  it('lists pending requests oldest first with the business attached', async () => {
    const { bed, first, second } = setup();
    const page = await bed.module.queries.listVerificationQueue.execute({}, bed.adminCtx());
    expect(page.ok && page.value.items.map((v) => v.id)).toEqual([first.id, second.id]);
    expect(page.ok && page.value.items[0]).toMatchObject({
      businessName: 'Chai Point',
      businessSlug: 'chai-point',
      status: 'pending',
    });
    const paged = await bed.module.queries.listVerificationQueue.execute(
      { limit: 1 },
      bed.adminCtx(),
    );
    expect(paged.ok && paged.value.nextCursor).not.toBeNull();
    const rest = await bed.module.queries.listVerificationQueue.execute(
      { limit: 1, cursor: paged.ok ? paged.value.nextCursor : null },
      bed.adminCtx(),
    );
    expect(rest.ok && rest.value.items.map((v) => v.id)).toEqual([second.id]);
  });

  it('filters decided history by status and business, newest first', async () => {
    const { bed, chai, first } = setup();
    await bed.module.useCases.decideVerification.execute(
      { requestId: first.id, decision: 'rejected', reason: 'Blurry PAN' },
      bed.adminCtx(),
    );
    const rejected = await bed.module.queries.listVerificationQueue.execute(
      { status: 'rejected' },
      bed.adminCtx(),
    );
    expect(rejected.ok && rejected.value.items.map((v) => v.id)).toEqual([first.id]);
    const forChai = await bed.module.queries.listVerificationQueue.execute(
      { status: 'all', organizationId: chai.id },
      bed.adminCtx(),
    );
    expect(forChai.ok && forChai.value.items).toHaveLength(1);
  });
});

describe('GetVerificationRequest', () => {
  it('signs every document and reports the ones that cannot be signed', async () => {
    const { bed, first } = setup();
    (bed.documents as InMemoryDocumentUrlSigner).missing.add(
      '11111111-0000-4000-8000-000000000002',
    );
    const detail = await bed.module.queries.getVerificationRequest.execute(
      { requestId: first.id },
      bed.adminCtx(),
    );
    expect(detail.ok).toBe(true);
    if (!detail.ok) return;
    expect(detail.value.documents[0]?.url).toContain('11111111-0000-4000-8000-000000000001');
    expect(
      detail.value.documents.map((d) => ({ ...d, url: d.url === null ? null : 'signed' })),
    ).toEqual([
      {
        fileId: '11111111-0000-4000-8000-000000000001',
        url: 'signed',
        expiresAt: '2026-06-01T09:11:00.000Z',
        error: null,
      },
      {
        fileId: '11111111-0000-4000-8000-000000000002',
        url: null,
        expiresAt: null,
        error: 'NOT_FOUND',
      },
    ]);
    const missing = await bed.module.queries.getVerificationRequest.execute(
      { requestId: '00000000-0000-4000-8000-0000000000ff' },
      bed.adminCtx(),
    );
    expect(missing.ok || missing.error.code).toBe('ADMIN_VERIFICATION_NOT_FOUND');
  });
});

describe('DecideVerification', () => {
  it('approves with both events and one audit entry, even after the audit handler runs', async () => {
    const { bed, chai, first } = setup();
    bed.bus.attach(
      new EventDispatcher(bed.audit.handlers, new InMemoryProcessedEventStore(), bed.logger),
    );
    const decided = await bed.module.useCases.decideVerification.execute(
      { requestId: first.id, decision: 'approved', reason: '  GST and PAN match ' },
      bed.adminCtx(),
    );
    expect(decided.ok && decided.value).toMatchObject({
      status: 'approved',
      decidedBy: bed.adminId,
      reason: 'GST and PAN match',
    });
    expect(bed.bus.published.map((e) => e.name)).toEqual([
      'VerificationDecided',
      'OrganizationVerified',
    ]);
    const decidedEvent = bed.bus.ofName('VerificationDecided')[0];
    const entries = bed.audit.trail.entries.filter((e) => e.action === 'verification.decided');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      eventId: decidedEvent?.id,
      organizationId: chai.id,
      actorId: bed.adminId,
    });
    expect(bed.bus.ofName('OrganizationVerified')[0]?.payload).toEqual({
      organizationId: chai.id,
      verifiedAt: '2026-06-01T09:01:00.000Z',
    });
  });

  it('rejects only with a reason and decides each request once', async () => {
    const { bed, first } = setup();
    const noReason = await bed.module.useCases.decideVerification.execute(
      { requestId: first.id, decision: 'rejected' },
      bed.adminCtx(),
    );
    expect(noReason.ok || noReason.error.code).toBe('ADMIN_REASON_REQUIRED');
    const rejected = await bed.module.useCases.decideVerification.execute(
      { requestId: first.id, decision: 'rejected', reason: 'Documents expired' },
      bed.adminCtx(),
    );
    expect(rejected.ok && rejected.value.status).toBe('rejected');
    expect(bed.bus.published.map((e) => e.name)).toEqual(['VerificationDecided']);
    const again = await bed.module.useCases.decideVerification.execute(
      { requestId: first.id, decision: 'approved' },
      bed.adminCtx(),
    );
    expect(again.ok || again.error.code).toBe('ADMIN_VERIFICATION_ALREADY_DECIDED');
  });

  it('refuses members and unknown requests', async () => {
    const { bed, chai, first } = setup();
    const member = await bed.module.useCases.decideVerification.execute(
      { requestId: first.id, decision: 'approved' },
      bed.userCtx(chai.ownerUserId, { organizationId: chai.id, permissions: '*' }),
    );
    expect(member.ok || member.error.code).toBe('FORBIDDEN');
    const ghost = await bed.module.useCases.decideVerification.execute(
      { requestId: '00000000-0000-4000-8000-0000000000ff', decision: 'approved' },
      bed.adminCtx(),
    );
    expect(ghost.ok || ghost.error.code).toBe('ADMIN_VERIFICATION_NOT_FOUND');
  });
});
