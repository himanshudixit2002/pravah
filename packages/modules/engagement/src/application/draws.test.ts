import { asId, type Result } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { verifyDraw } from '../domain/draw/proof';
import { createEngagementTestKit, type EngagementTestKit } from '../infrastructure/test-kit';

const CAMPAIGN = '30000000-0000-4000-8000-000000000001';
const DAY = 86_400_000;
const U1 = asId<'UserId'>('dddddddd-0000-4000-8000-000000000001');
const U2 = asId<'UserId'>('dddddddd-0000-4000-8000-000000000002');

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.error.code} ${JSON.stringify(r.error.details)}`);
  return r.value;
}

const inr = (amount: string) => ({ amount, currency: 'INR' });

async function setup(kit: EngagementTestKit = createEngagementTestKit()) {
  kit.subscribe();
  const owner = kit.owner();
  const uc = kit.module.useCases;
  const scooter = must(
    await uc.createPrize.execute(
      {
        name: 'Scooter',
        value: inr('7500000'),
        costSource: 'cash',
        fulfilmentMethods: ['pickup'],
        stock: 1,
      },
      owner,
    ),
  );
  const watch = must(
    await uc.createPrize.execute(
      {
        name: 'Smart watch',
        value: inr('250000'),
        costSource: 'cash',
        fulfilmentMethods: ['pickup', 'delivery'],
        stock: 5,
      },
      owner,
    ),
  );
  const now = kit.clock.now().getTime();
  const draw = must(
    await uc.createDraw.execute(
      {
        campaignId: CAMPAIGN,
        name: 'Diwali bumper draw',
        mode: 'scheduled',
        scheduledAt: new Date(now + 7 * DAY).toISOString(),
        entriesCloseAt: new Date(now + 6 * DAY).toISOString(),
        compliance: {
          terms: 'One entry per ₹500 spent.',
          jurisdiction: 'IN',
          eligibleRegions: [],
          minimumAge: 18,
          freeEntryEnabled: true,
        },
        tiers: [
          { tierNo: 1, name: 'Bumper', prizeId: scooter.id, winnerCount: 1, alternateCount: 1 },
          { tierNo: 2, name: 'Watches', prizeId: watch.id, winnerCount: 2, alternateCount: 1 },
        ],
      },
      owner,
    ),
  );
  return { kit, owner, uc, scooter, watch, draw };
}

async function grant(
  kit: EngagementTestKit,
  customerId: string,
  entries: number,
  invoiceId: string | null,
  drawId: string | null = null,
) {
  await kit.bus.publish([
    kit.events.rewardGranted({
      customerId,
      campaignId: CAMPAIGN,
      rewardType: 'draw_entries',
      drawEntries: entries,
      drawId,
      sourceType: 'invoice',
      sourceId: invoiceId,
    }),
  ]);
}

describe('draw lifecycle (in-memory, end to end)', () => {
  it('schedules with a hidden seed, collects entries, commits, re-checks eligibility, runs and publishes a verifiable proof', async () => {
    const { kit, owner, uc, scooter, watch, draw } = await setup();
    expect(draw.status).toBe('draft');
    const scheduled = must(
      await uc.scheduleDraw.execute({ drawId: draw.id, expectedVersion: draw.version }, owner),
    );
    expect(scheduled.seedCommitmentHash).toMatch(/^[0-9a-f]{64}$/);
    const early = await kit.deps.secrets.reveal(asId(draw.id));
    expect(!early.ok && early.error.code).toBe('DRAW_SECRET_UNAVAILABLE');

    const c1 = kit.customer('Rahul Sharma', { userId: U1, phone: '+919876543210' });
    const c2 = kit.customer('Meera Iyer', { phone: '+919876543211' });
    const c3 = kit.customer('Asha Kulkarni');
    const c4 = kit.customer('Deepak Nair');
    const c5 = kit.customer('Farah Khan');
    const c6 = kit.customer('Gopal Rao');
    await grant(kit, c1, 2, '50000000-0000-4000-8000-000000000001', draw.id);
    await grant(kit, c2, 1, '50000000-0000-4000-8000-000000000002');
    await grant(kit, c3, 3, '50000000-0000-4000-8000-000000000003');
    await grant(kit, c4, 1, '50000000-0000-4000-8000-000000000004');
    await grant(kit, c5, 1, '50000000-0000-4000-8000-000000000005');
    await grant(kit, c6, 1, '50000000-0000-4000-8000-000000000006');
    // A redelivered grant adds nothing; a void before commit makes the entry ineligible.
    const redelivered = kit.bus.published.find((e) => e.name === 'RewardGranted');
    if (redelivered)
      await kit.deps.entries.addFromGrant({
        id: asId('00000000-0000-4000-8000-0000000000ff'),
        organizationId: kit.organizationId,
        campaignId: asId(CAMPAIGN),
        requestedDrawId: null,
        customerId: c1,
        weight: 2,
        sourceRef: redelivered.id,
        sourceInvoiceId: null,
        now: kit.clock.now(),
      });
    await kit.bus.publish([kit.events.invoiceVoided('50000000-0000-4000-8000-000000000006', c6)]);

    const free = must(
      await uc.addFreeEntry.execute(
        {
          drawId: draw.id,
          organizationId: kit.organizationId,
          captchaToken: 'ok',
          ageConfirmed: true,
          acceptTerms: true,
        },
        kit.user(U1),
      ),
    );
    expect(free).toMatchObject({ source: 'free_entry', weight: 1, drawName: 'Diwali bumper draw' });
    const twice = await uc.addFreeEntry.execute(
      {
        drawId: draw.id,
        organizationId: kit.organizationId,
        captchaToken: 'ok',
        ageConfirmed: true,
        acceptTerms: true,
      },
      kit.user(U1),
    );
    expect(!twice.ok && twice.error.code).toBe('FREE_ENTRY_DUPLICATE');
    kit.customer('Neha Verma', { userId: U2 });
    const bot = await uc.addFreeEntry.execute(
      {
        drawId: draw.id,
        organizationId: kit.organizationId,
        captchaToken: 'fail',
        ageConfirmed: true,
        acceptTerms: true,
      },
      kit.user(U2),
    );
    expect(!bot.ok && bot.error.code).toBe('ENGAGEMENT_CAPTCHA_FAILED');
    const minor = await uc.addFreeEntry.execute(
      {
        drawId: draw.id,
        organizationId: kit.organizationId,
        captchaToken: 'ok',
        ageConfirmed: false,
        acceptTerms: true,
      },
      kit.user(U2),
    );
    expect(!minor.ok && minor.error.code).toBe('ENGAGEMENT_INELIGIBLE_AGE');

    kit.clock.advance(6 * DAY);
    const committed = must(await uc.commitDraw.execute({ drawId: draw.id }, owner));
    expect(committed).toMatchObject({ status: 'committed', committedEntryCount: 6 });
    const scheduledEvent = kit.bus.ofName('DrawScheduled')[0];
    expect(scheduledEvent?.payload).toMatchObject({
      seedCommitmentHash: scheduled.seedCommitmentHash,
      entryListHash: committed.committedEntryListHash,
    });

    // After commit: a new grant waits in the pool; a voided invoice is excluded at draw time.
    const c7 = kit.customer('Late Entrant');
    await grant(kit, c7, 1, '50000000-0000-4000-8000-000000000007');
    await kit.bus.publish([kit.events.invoiceVoided('50000000-0000-4000-8000-000000000005', c5)]);

    const notDue = await uc.runDraw.execute({ drawId: draw.id }, owner);
    expect(!notDue.ok && notDue.error.code).toBe('DRAW_NOT_DUE');
    kit.clock.advance(DAY);
    const run = must(await uc.runDraw.execute({ drawId: draw.id }, owner));
    expect(run).toMatchObject({ winners: 3, alternates: 1, unfilledPositions: 1 });
    expect(run.draw.status).toBe('completed');
    expect(kit.bus.ofName('DrawCompleted')).toHaveLength(1);
    expect(kit.bus.ofName('WinnerAnnounced')).toHaveLength(3);
    const winnerCustomers = kit.bus.ofName('WinnerAnnounced').map((e) => e.payload.customerId);
    expect(winnerCustomers).not.toContain(c5);
    expect(winnerCustomers).not.toContain(c6);
    expect(winnerCustomers).not.toContain(c7);

    const verification = must(
      await kit.module.queries.getDrawVerification.execute({ drawId: draw.id }),
    );
    expect(verification.verification.valid).toBe(true);
    expect(verification.proof.excluded.map((e) => e.reason)).toEqual(['invoice_voided']);
    expect(verifyDraw({ ...verification.proof, entropy: 'tampered' })).toBe(false);
    expect(must(await kit.deps.secrets.reveal(asId(draw.id)))).toBe(verification.proof.serverSeed);

    const page = must(await kit.module.queries.getDrawPublic.execute({ drawId: draw.id }, owner));
    expect(page.phase).toBe('completed');
    expect(page.reveal).toHaveLength(3);
    expect(page.reveal.at(-1)?.tierName).toBe('Bumper');
    expect(page.reveal.every((s) => /^[^ ]+( .\.)?$/.test(s.maskedName))).toBe(true);
    expect((await kit.deps.prizes.findById(kit.organizationId, asId(scooter.id))).ok).toBe(true);
    expect(kit.store.prizes.get(scooter.id)?.stock).toBe(0);
    expect(kit.store.prizes.get(watch.id)?.stock).toBe(3);

    const mine = must(await kit.module.queries.listMyEntries.execute({}, kit.user(U1)));
    expect(mine.items.map((e) => e.source).sort()).toEqual(['free_entry', 'reward']);
    const again = must(await uc.runDraw.execute({ drawId: draw.id }, owner));
    expect(again.winners).toBe(3);
  });

  it('enforces permissions, plan features and the draft-only edit rule', async () => {
    const { kit, uc, draw } = await setup();
    const viewer = kit.member(['campaign.view']);
    const forbidden = await uc.scheduleDraw.execute({ drawId: draw.id }, viewer);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    kit.entitlements.deny('lucky_draws');
    const gated = await uc.scheduleDraw.execute({ drawId: draw.id }, kit.owner());
    expect(!gated.ok && gated.error.code).toBe('FEATURE_NOT_IN_PLAN');
    const stale = await uc.updateDraw.execute(
      { drawId: draw.id, expectedVersion: 9, name: 'x' },
      kit.owner(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const renamed = must(
      await uc.updateDraw.execute(
        { drawId: draw.id, expectedVersion: draw.version, name: 'Mega draw' },
        kit.owner(),
      ),
    );
    expect(renamed.name).toBe('Mega draw');
    const listed = must(
      await kit.module.queries.listDraws.execute({ status: 'draft' }, kit.owner()),
    );
    expect(listed.items.map((d) => d.id)).toEqual([draw.id]);
  });

  it('runs due draws from the scheduler and cancels draws back into the pool', async () => {
    const { kit, owner, uc, draw } = await setup();
    must(await uc.scheduleDraw.execute({ drawId: draw.id }, owner));
    for (const name of ['A One', 'B Two', 'C Three', 'D Four'])
      await grant(kit, kit.customer(name), 1, null);
    const refused = await kit.module.jobs.runDueDraws.execute({}, owner);
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    kit.clock.advance(8 * DAY);
    const report = must(await kit.module.jobs.runDueDraws.execute({}, kit.worker()));
    expect(report).toEqual({ committed: 1, completed: 1, failed: [] });
    expect(must(await kit.module.queries.getDraw.execute({ drawId: draw.id }, owner)).status).toBe(
      'completed',
    );

    const { draw: second } = await setup(kit);
    const named = kit.customer('Named Entrant');
    await grant(kit, named, 1, null, second.id);
    const cancelled = must(
      await uc.cancelDraw.execute({ drawId: second.id, reason: 'Festival postponed' }, owner),
    );
    expect(cancelled.status).toBe('cancelled');
    expect([...kit.store.entries.values()].find((e) => e.customerId === named)?.drawId).toBeNull();
    expect(kit.bus.ofName('DrawCancelled')[0]?.payload.reason).toBe('Festival postponed');
  });
});
