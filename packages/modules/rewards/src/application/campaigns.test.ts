import { asId, type EntitlementService, type FeatureKey, type LimitKey } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { KIT_ORG, createRewardsTestKit } from '../infrastructure/test-kit';

function plan(features: readonly FeatureKey[], activeCampaigns: number | null): EntitlementService {
  return {
    can: (_org, feature) => Promise.resolve(features.includes(feature)),
    limit: (_org, key: LimitKey) =>
      Promise.resolve({ key, limit: key === 'active_campaigns' ? activeCampaigns : null, used: 0, remaining: activeCampaigns }),
  };
}

const STARTER = plan(['coupons'], 1);

describe('CreateCampaign / UpdateCampaign', () => {
  it('creates a draft from a template, keeping the template rules and defaults', async () => {
    const kit = createRewardsTestKit();
    const result = await kit.module.useCases.createCampaign.execute(
      { templateKey: 'tiered_spend', settings: { name: 'Diwali tiers', schedule: { startsAt: '2026-03-01T00:00:00.000Z' } } },
      kit.ctx(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ status: 'draft', templateKey: 'tiered_spend', stacking: 'priority', priority: 10, rulesVersion: 1 });
    expect((result.value.rules as { rules: { id: string }[] }).rules.map((r) => r.id)).toEqual(['gold', 'silver', 'bronze']);
  });

  it('reports rule problems with paths and refuses features outside the plan', async () => {
    const kit = createRewardsTestKit({ entitlements: STARTER });
    const bad = await kit.module.useCases.createCampaign.execute(
      {
        settings: {
          name: 'Broken',
          schedule: { startsAt: '2026-03-01T00:00:00.000Z' },
          rules: { v: 1, rules: [{ id: 'x', name: 'X', priority: 1, when: { type: 'invoice_total' }, then: [{ type: 'free_delivery' }] }] },
        },
      },
      kit.ctx(),
    );
    expect(!bad.ok && bad.error.code).toBe('CAMPAIGN_INVALID');
    const vouchers = await kit.module.useCases.createCampaign.execute(
      { templateKey: 'spend_get', settings: { name: 'Needs vouchers', schedule: { startsAt: '2026-03-01T00:00:00.000Z' } } },
      kit.ctx(),
    );
    expect(!vouchers.ok && vouchers.error).toMatchObject({ code: 'FEATURE_NOT_IN_PLAN', details: { feature: 'vouchers' } });
    const noPermission = await kit.module.useCases.createCampaign.execute(
      { settings: { name: 'Cashier', schedule: { startsAt: '2026-03-01T00:00:00.000Z' } } },
      kit.ctx({ permissions: ['voucher.redeem'] }),
    );
    expect(!noPermission.ok && noPermission.error.code).toBe('FORBIDDEN');
  });

  it('edits drafts with optimistic concurrency and versions the rules', async () => {
    const kit = createRewardsTestKit();
    const created = await kit.module.useCases.createCampaign.execute(
      { templateKey: 'spend_get', settings: { name: 'Edit me', schedule: { startsAt: '2026-03-01T00:00:00.000Z' } } },
      kit.ctx(),
    );
    if (!created.ok) throw new Error('setup');
    const renamed = await kit.module.useCases.updateCampaign.execute(
      { campaignId: created.value.id, expectedVersion: 1, settings: { name: 'Renamed', perCustomerLimit: 2 } },
      kit.ctx(),
    );
    expect(renamed.ok && renamed.value).toMatchObject({ name: 'Renamed', perCustomerLimit: 2, version: 2, rulesVersion: 1 });
    const stale = await kit.module.useCases.updateCampaign.execute(
      { campaignId: created.value.id, expectedVersion: 1, settings: { name: 'Stale' } },
      kit.ctx(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const rules = await kit.module.useCases.updateCampaign.execute(
      {
        campaignId: created.value.id,
        expectedVersion: 2,
        settings: { rules: { v: 1, rules: [{ id: 'n', name: 'N', priority: 1, when: { type: 'first_purchase' }, then: [{ type: 'grant_points', points: 5 }] }] } },
      },
      kit.ctx(),
    );
    expect(rules.ok && rules.value.rulesVersion).toBe(2);
  });
});

describe('publishing workflow', () => {
  it('activates now, emits CampaignActivated and refuses edits while active', async () => {
    const kit = createRewardsTestKit();
    const id = await kit.activeCampaign();
    expect(kit.bus.ofName('CampaignActivated').map((e) => e.payload.campaignId)).toEqual([id]);
    const edit = await kit.module.useCases.updateCampaign.execute({ campaignId: id, expectedVersion: 2, settings: { name: 'Nope' } }, kit.ctx());
    expect(!edit.ok && edit.error.code).toBe('CAMPAIGN_NOT_EDITABLE');
  });

  it('schedules a future campaign, keeps its plan slot and starts it on the tick', async () => {
    const kit = createRewardsTestKit({ entitlements: plan(['coupons', 'vouchers'], 1) });
    const created = await kit.module.useCases.createCampaign.execute(
      {
        templateKey: 'spend_get',
        settings: { name: 'Later', terms: 'T&C apply', schedule: { startsAt: '2026-04-10T00:00:00.000Z' } },
      },
      kit.ctx(),
    );
    if (!created.ok) throw new Error('setup');
    const scheduled = await kit.module.useCases.activateCampaign.execute({ campaignId: created.value.id, expectedVersion: 1 }, kit.ctx());
    expect(scheduled.ok && scheduled.value.status).toBe('scheduled');
    expect(kit.bus.ofName('CampaignActivated')).toHaveLength(0);
    const second = await kit.module.useCases.createCampaign.execute(
      { templateKey: 'spend_get', settings: { name: 'Over the limit', terms: 'T&C', schedule: { startsAt: '2026-03-01T00:00:00.000Z' } } },
      kit.ctx(),
    );
    if (!second.ok) throw new Error('setup');
    const blocked = await kit.module.useCases.activateCampaign.execute({ campaignId: second.value.id, expectedVersion: 1 }, kit.ctx());
    expect(!blocked.ok && blocked.error).toMatchObject({ code: 'LIMIT_EXCEEDED', details: { limit: 'active_campaigns', max: 1, used: 1 } });
    kit.clock.set('2026-04-10T00:00:00.000Z');
    const tick = await kit.module.useCases.scheduleTick.execute({}, kit.serviceCtx());
    expect(tick).toEqual({ ok: true, value: { activated: 1, ended: 0, skipped: 0 } });
    expect(kit.bus.ofName('CampaignActivated').map((e) => e.payload.campaignId)).toEqual([created.value.id]);
    expect(await kit.module.useCases.scheduleTick.execute({}, kit.ctx())).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('pauses, resumes, ends and archives with the matching events', async () => {
    const kit = createRewardsTestKit();
    const id = await kit.activeCampaign();
    const pause = await kit.module.useCases.pauseCampaign.execute({ campaignId: id, expectedVersion: 2 }, kit.ctx());
    expect(pause.ok && pause.value.status).toBe('paused');
    const resume = await kit.module.useCases.resumeCampaign.execute({ campaignId: id, expectedVersion: 3 }, kit.ctx());
    expect(resume.ok && resume.value.status).toBe('active');
    const end = await kit.module.useCases.endCampaign.execute({ campaignId: id, expectedVersion: 4 }, kit.ctx());
    expect(end.ok && end.value).toMatchObject({ status: 'ended', endedReason: 'manual' });
    const archive = await kit.module.useCases.archiveCampaign.execute({ campaignId: id, expectedVersion: 5 }, kit.ctx());
    expect(archive.ok && archive.value.status).toBe('archived');
    expect(kit.bus.published.map((e) => e.name)).toEqual(['CampaignActivated', 'CampaignPaused', 'CampaignActivated', 'CampaignEnded']);
    const again = await kit.module.useCases.endCampaign.execute({ campaignId: id, expectedVersion: 6 }, kit.ctx());
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
    const unpublishable = await kit.module.useCases.pauseCampaign.execute({ campaignId: id, expectedVersion: 6 }, kit.ctx({ permissions: ['campaign.manage'] }));
    expect(!unpublishable.ok && unpublishable.error.code).toBe('FORBIDDEN');
  });

  it('ends campaigns on schedule and on exhausted budget in the tick', async () => {
    const kit = createRewardsTestKit();
    const id = await kit.activeCampaign({ schedule: { startsAt: '2026-03-01T00:00:00.000Z', endsAt: '2026-04-02T00:00:00.000Z' } });
    kit.clock.set('2026-04-02T00:00:00.000Z');
    expect(await kit.module.useCases.scheduleTick.execute({}, kit.serviceCtx())).toEqual({ ok: true, value: { activated: 0, ended: 1, skipped: 0 } });
    expect(kit.bus.ofName('CampaignEnded')[0]?.payload).toMatchObject({ campaignId: id, reason: 'schedule' });
  });
});

describe('ValidateRules, PreviewCampaign, queries', () => {
  it('validates rules for the builder with features and stages', async () => {
    const kit = createRewardsTestKit();
    const valid = await kit.module.useCases.validateRules.execute(
      { rules: { v: 1, rules: [{ id: 'a', name: 'A', priority: 1, when: { type: 'first_purchase' }, then: [{ type: 'instant_win_play', game: 'spin_wheel' }] }] } },
      kit.ctx({ permissions: ['campaign.view'] }),
    );
    expect(valid).toEqual({ ok: true, value: { valid: true, issues: [], features: ['instant_win'], stages: ['post_purchase'] } });
    const invalid = await kit.module.useCases.validateRules.execute({ rules: { v: 2 } }, kit.ctx());
    expect(invalid.ok && invalid.value.issues.map((i) => i.path)).toEqual(['v', 'rules']);
  });

  it('previews, gets, lists and lists templates', async () => {
    const kit = createRewardsTestKit();
    const id = await kit.activeCampaign();
    const preview = await kit.module.useCases.previewCampaign.execute({ campaignId: id }, kit.ctx());
    expect(preview.ok && preview.value.rules[0]?.rewards[0]?.text).toBe('A ₹100 voucher, valid 30 days');
    const cashier = kit.ctx({ permissions: ['voucher.redeem'] });
    expect((await kit.module.queries.getCampaign.execute({ campaignId: id }, cashier)).ok).toBe(true);
    const list = await kit.module.queries.listCampaigns.execute({ status: 'active', limit: 10 }, kit.ctx());
    expect(list.ok && list.value.items.map((c) => c.id)).toEqual([id]);
    const other = await kit.module.queries.getCampaign.execute({ campaignId: id }, kit.ctx({ organizationId: asId('b0000000-0000-4000-8000-000000000009') }));
    expect(!other.ok && other.error.code).toBe('CAMPAIGN_NOT_FOUND');
    const templates = await kit.module.queries.listTemplates.execute({}, kit.ctx());
    expect(templates.ok && templates.value).toHaveLength(10);
    expect(KIT_ORG).toBeTruthy();
  });
});

describe('SimulateCampaign', () => {
  it('needs the campaign_simulation feature', async () => {
    const kit = createRewardsTestKit({ entitlements: plan(['coupons', 'vouchers'], null) });
    const id = await kit.activeCampaign();
    const refused = await kit.module.useCases.simulateCampaign.execute({ campaignId: id }, kit.ctx());
    expect(!refused.ok && refused.error).toMatchObject({ code: 'FEATURE_NOT_IN_PLAN', details: { feature: 'campaign_simulation' } });
  });

  it('replays recorded invoices against a draft and projects cost', async () => {
    const kit = createRewardsTestKit();
    kit.clock.set('2026-03-20T09:00:00.000Z');
    await kit.issueInvoice({ id: 'd0000000-0000-4000-8000-000000000001', number: 'A-1', customerId: asId('e0000000-0000-4000-8000-000000000001'), total: 800 });
    await kit.issueInvoice({ id: 'd0000000-0000-4000-8000-000000000002', number: 'A-2', customerId: null, total: 900 });
    await kit.issueInvoice({ id: 'd0000000-0000-4000-8000-000000000003', number: 'A-3', customerId: asId('e0000000-0000-4000-8000-000000000002'), total: 100 });
    kit.clock.set('2026-04-01T09:00:00.000Z');
    const created = await kit.module.useCases.createCampaign.execute(
      { templateKey: 'spend_get', settings: { name: 'Draft', schedule: { startsAt: '2026-05-01T00:00:00.000Z' }, rules: { v: 1, rules: [{ id: 's', name: 'S', priority: 1, when: { type: 'invoice_total', gte: '50000' }, then: [{ type: 'issue_voucher', value: '10000' }] }] } } },
      kit.ctx(),
    );
    if (!created.ok) throw new Error('setup');
    const simulated = await kit.module.useCases.simulateCampaign.execute({ campaignId: created.value.id, days: 30, redemptionRateBasisPoints: 5000 }, kit.ctx());
    expect(simulated.ok && simulated.value).toMatchObject({
      purchasesEvaluated: 3,
      purchasesMatched: 2,
      awards: 1,
      vouchers: 1,
      withoutCustomer: 1,
      voucherValue: { amount: '10000', currency: 'INR' },
      expectedCost: { amount: '5000', currency: 'INR' },
      truncated: false,
    });
  });
});
