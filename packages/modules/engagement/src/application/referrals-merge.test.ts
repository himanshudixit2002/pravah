import { asId, type Result } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createEngagementTestKit } from '../infrastructure/test-kit';

const CAMPAIGN = '30000000-0000-4000-8000-000000000005';
const RAVI = asId<'UserId'>('dddddddd-0000-4000-8000-000000000401');
const MEERA = asId<'UserId'>('dddddddd-0000-4000-8000-000000000402');
const inr = (amount: string) => ({ amount, currency: 'INR' });
const INV = (n: number) => `50000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.error.code} ${JSON.stringify(r.error.details)}`);
  return r.value;
}

async function setup() {
  const kit = createEngagementTestKit();
  kit.subscribe();
  const owner = kit.owner();
  must(
    await kit.module.useCases.configureLoyalty.execute(
      {
        earnRateBp: 100,
        visitPoints: 0,
        minSpend: inr('0'),
        redeemValuePerPoint: inr('25'),
        minRedeemPoints: 0,
        tiers: [
          { key: 'silver', name: 'Silver', threshold: 0, earnMultiplierBp: 10_000, perks: [] },
          { key: 'gold', name: 'Gold', threshold: 150, earnMultiplierBp: 10_000, perks: [] },
        ],
        expiryMonths: null,
        voidPolicy: 'reverse_full',
        referral: {
          enabled: true,
          minQualifyingInvoice: inr('50000'),
          maxReferralsPerReferrer: 5,
          deviceReuseLimit: 1,
          velocityWindowDays: 30,
        },
        isActive: true,
      },
      owner,
    ),
  );
  const ravi = kit.customer('Ravi Kumar', {
    userId: RAVI,
    phone: '+919876543210',
    email: 'ravi@example.com',
  });
  const meera = kit.customer('Meera Iyer', { userId: MEERA, phone: '+919876543211' });
  return { kit, owner, ravi, meera };
}

describe('referrals', () => {
  it('creates one code per customer, qualifies on the first qualifying invoice and marks rewarded', async () => {
    const { kit, owner, ravi, meera } = await setup();
    const uc = kit.module.useCases;
    const link = must(
      await uc.createReferralCode.execute(
        { organizationId: kit.organizationId, deviceId: 'device-ravi' },
        kit.user(RAVI),
      ),
    );
    expect(link.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
    expect(link.link).toBe(`https://pravah.app/r/${link.code}`);
    expect(
      must(
        await uc.createReferralCode.execute({ organizationId: kit.organizationId }, kit.user(RAVI)),
      ).code,
    ).toBe(link.code);
    expect(
      must(
        await kit.module.queries.getReferralLink.execute(
          { organizationId: kit.organizationId },
          kit.user(RAVI),
        ),
      ).code,
    ).toBe(link.code);

    const applied = must(
      await uc.applyReferral.execute(
        {
          code: link.code.toLowerCase(),
          organizationId: kit.organizationId,
          deviceId: 'device-meera',
        },
        kit.user(MEERA),
      ),
    );
    expect(applied).toMatchObject({
      status: 'pending',
      referrerCustomerId: ravi,
      referredCustomerId: meera,
    });
    const again = await uc.applyReferral.execute(
      { code: link.code, organizationId: kit.organizationId },
      kit.user(MEERA),
    );
    expect(!again.ok && again.error.code).toBe('REFERRAL_ALREADY_REFERRED');

    await kit.bus.publish([kit.events.invoiceIssued(INV(1), meera, 30_000)]);
    expect(kit.bus.ofName('ReferralCompleted')).toHaveLength(0);
    await kit.bus.publish([kit.events.invoiceIssued(INV(2), meera, 80_000)]);
    expect(kit.bus.ofName('ReferralCompleted')[0]?.payload).toMatchObject({
      referrerCustomerId: ravi,
      qualifyingInvoiceId: INV(2),
    });
    await kit.bus.publish([
      kit.events.rewardGranted({
        customerId: ravi,
        campaignId: CAMPAIGN,
        rewardType: 'points',
        points: 100,
        sourceType: 'referral',
        sourceId: applied.id,
      }),
    ]);
    const listed = must(await kit.module.queries.listReferrals.execute({}, owner));
    expect(listed.items[0]).toMatchObject({ status: 'rewarded', qualifyingInvoiceId: INV(2) });
  });

  it('rejects self-referrals and device reuse, reporting suspicious ones to the risk queue', async () => {
    const { kit, owner, ravi } = await setup();
    const uc = kit.module.useCases;
    const link = must(
      await uc.createReferralCode.execute(
        { organizationId: kit.organizationId, customerId: ravi, deviceId: 'device-ravi' },
        owner,
      ),
    );
    const twin = kit.customer('Ravi K', { phone: '+919876543210' });
    const self = must(
      await uc.applyReferral.execute(
        { code: link.code, organizationId: kit.organizationId, referredCustomerId: twin },
        owner,
      ),
    );
    expect(self).toMatchObject({ status: 'rejected', fraudFlags: ['self_referral_phone'] });
    expect(kit.riskSignals.signals).toHaveLength(1);
    expect(kit.riskSignals.signals[0]).toMatchObject({
      kind: 'referral',
      subjectId: self.id,
      score: 95,
    });

    const a = kit.customer('Anil Shah');
    const b = kit.customer('Bina Shah');
    must(
      await uc.applyReferral.execute(
        {
          code: link.code,
          organizationId: kit.organizationId,
          referredCustomerId: a,
          deviceId: 'device-x',
        },
        owner,
      ),
    );
    const reused = must(
      await uc.applyReferral.execute(
        {
          code: link.code,
          organizationId: kit.organizationId,
          referredCustomerId: b,
          deviceId: 'device-x',
        },
        owner,
      ),
    );
    expect(reused.fraudFlags).toContain('device_reuse');
    kit.blocklist.block('device', 'BANNED-1');
    const c = kit.customer('Chetan Rao');
    const banned = must(
      await uc.applyReferral.execute(
        {
          code: link.code,
          organizationId: kit.organizationId,
          referredCustomerId: c,
          deviceId: 'banned-1',
        },
        owner,
      ),
    );
    expect(banned.fraudFlags).toContain('device_blocklisted');
    const old = kit.customer('Old Customer', { visits: 3 });
    const notNew = must(
      await uc.applyReferral.execute(
        { code: link.code, organizationId: kit.organizationId, referredCustomerId: old },
        owner,
      ),
    );
    expect(notNew.fraudFlags).toEqual(['not_new_customer']);
    expect(kit.riskSignals.signals).toHaveLength(3);
    const unknown = await uc.applyReferral.execute(
      { code: 'ZZZZZZZZ', organizationId: kit.organizationId, referredCustomerId: c },
      owner,
    );
    expect(!unknown.ok && unknown.error.code).toBe('REFERRAL_CODE_NOT_FOUND');
  });
});

describe('CustomerMerged fold (ADR-0075)', () => {
  it('folds loyalty, moves entries, plays, winners and codes, rejects merge-made self-referrals; idempotent', async () => {
    const { kit, ravi, meera } = await setup();
    const uc = kit.module.useCases;
    await kit.bus.publish([
      kit.events.invoiceIssued(INV(10), ravi, 1_000_000),
      kit.events.invoiceIssued(INV(11), meera, 600_000),
    ]);
    await kit.bus.publish([
      kit.events.rewardGranted({
        customerId: meera,
        campaignId: CAMPAIGN,
        rewardType: 'draw_entries',
        drawEntries: 2,
      }),
      kit.events.rewardGranted({
        customerId: meera,
        campaignId: CAMPAIGN,
        rewardType: 'instant_win_play',
      }),
    ]);
    const code = must(
      await uc.createReferralCode.execute({ organizationId: kit.organizationId }, kit.user(MEERA)),
    );
    must(
      await uc.applyReferral.execute(
        { code: code.code, organizationId: kit.organizationId },
        kit.user(RAVI),
      ),
    );
    const merged = kit.events.customerMerged(ravi, [meera]);
    await kit.bus.publish([merged]);
    const survivor = must(await kit.deps.accounts.find(kit.organizationId, ravi));
    expect(survivor?.balance).toBe(160);
    expect(survivor?.lifetimePoints).toBe(160);
    expect(survivor?.tierKey).toBe('gold');
    const loser = kit.store.accounts.get(`${kit.organizationId}:${meera}`);
    expect(loser).toMatchObject({ balance: 0, mergedIntoCustomerId: ravi });
    expect([...kit.store.entries.values()].every((e) => e.customerId === ravi)).toBe(true);
    expect([...kit.store.plays.values()].every((p) => p.customerId === ravi)).toBe(true);
    expect([...kit.store.referrals.values()][0]).toMatchObject({
      status: 'rejected',
      rejectReason: 'self_referral_after_merge',
    });
    const transfers = kit.store.ledger.filter((e) => e.kind === 'transfer');
    expect(transfers.map((e) => e.delta).sort((x, y) => x - y)).toEqual([-60, 60]);
    // Facts that arrive later for the retired customer land on the survivor.
    await kit.bus.publish([kit.events.invoiceIssued(INV(12), meera, 100_000)]);
    expect(must(await kit.deps.accounts.find(kit.organizationId, ravi))?.balance).toBe(170);
    // A second delivery (new event id, same merge) finds nothing to move.
    await kit.bus.publish([kit.events.customerMerged(ravi, [meera])]);
    expect(kit.store.ledger.filter((e) => e.kind === 'transfer')).toHaveLength(2);
  });
});
