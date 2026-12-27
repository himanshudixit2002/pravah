import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_ID, NOW, ORG, SIMPLE_RULES, TIERED_RULES, inr, issuePaths, settings } from '../fixtures';
import { defaultRegistries } from '../rules/defaults';
import { CAMPAIGN_STATUSES } from '../types';
import { Campaign } from './campaign';
import { type CampaignSettings } from './settings';
import { campaignStatusMachine } from './status';

const registries = defaultRegistries();

function create(overrides: Partial<CampaignSettings> = {}) {
  return Campaign.create(
    { id: CAMPAIGN_ID, organizationId: ORG, currency: 'INR', settings: settings(overrides), now: NOW, actorId: null },
    registries,
  );
}

function created(overrides: Partial<CampaignSettings> = {}): Campaign {
  const result = create(overrides);
  if (!result.ok) throw new Error(JSON.stringify(result.error.details));
  return result.value;
}

describe('campaign status machine', () => {
  it('has exactly the documented edges', () => {
    expect(campaignStatusMachine.edges()).toEqual([
      ['draft', 'schedule', 'scheduled'],
      ['draft', 'activate', 'active'],
      ['draft', 'archive', 'archived'],
      ['scheduled', 'unschedule', 'draft'],
      ['scheduled', 'activate', 'active'],
      ['scheduled', 'end', 'ended'],
      ['active', 'pause', 'paused'],
      ['active', 'end', 'ended'],
      ['paused', 'resume', 'active'],
      ['paused', 'end', 'ended'],
      ['ended', 'archive', 'archived'],
    ]);
    expect(campaignStatusMachine.states).toEqual([...CAMPAIGN_STATUSES]);
    expect(campaignStatusMachine.isTerminal('archived')).toBe(true);
    const bad = campaignStatusMachine.transition('archived', 'activate');
    expect(!bad.ok && bad.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});

describe('Campaign.create', () => {
  it('creates a draft with zeroed counters and rules version 1', () => {
    const campaign = created();
    expect(campaign.snapshot()).toMatchObject({ status: 'draft', issuedCount: 0, rulesVersion: 1, version: 1, name: 'Festive bonanza' });
    expect(campaign.snapshot().spent.isZero()).toBe(true);
  });

  it('collects every settings problem with a path', () => {
    const result = create({
      name: ' x ',
      jurisdiction: 'India',
      budget: inr(0),
      issuanceCap: 0,
      perDayLimit: 1.5,
      priority: 5000,
      eligibility: { branchIds: ['not-a-uuid'], productIds: [], categoryIds: [], segmentIds: [] },
      schedule: { startsAt: NOW, endsAt: NOW, timezone: 'Mars/Olympus', activeDays: [8], activeHours: { from: '10:00', to: '10:00' } },
      rules: { v: 1, rules: [{ id: 'x', name: 'X', priority: 1, when: { type: 'nope' }, then: [] }] },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CAMPAIGN_INVALID');
    const paths = issuePaths(result.error.details);
    expect(paths).toEqual(
      expect.arrayContaining([
        'name',
        'jurisdiction',
        'schedule',
        'budget',
        'issuanceCap',
        'perDayLimit',
        'eligibility.branchIds',
        'priority',
        'rules.rules[0].when.type',
        'rules.rules[0].then',
      ]),
    );
  });

  it('refuses a budget in another currency', () => {
    const result = create({ budget: Money.of(10_000, 'USD') });
    expect(!result.ok && issuePaths(result.error.details)).toEqual(['budget']);
    expect(create({ budget: inr(5) }).ok).toBe(true);
  });
});

describe('Campaign.update', () => {
  it('edits drafts, trims the name and bumps the rules version only when rules change', () => {
    const campaign = created();
    expect(campaign.update(settings({ name: '  Renamed  ' }), registries, NOW, null).ok).toBe(true);
    expect(campaign.snapshot()).toMatchObject({ name: 'Renamed', rulesVersion: 1 });
    expect(campaign.update(settings({ rules: TIERED_RULES }), registries, NOW, null).ok).toBe(true);
    expect(campaign.snapshot().rulesVersion).toBe(2);
  });

  it('refuses edits while scheduled, active or ended', () => {
    const campaign = created();
    expect(campaign.transition('activate', NOW, null).ok).toBe(true);
    const refused = campaign.update(settings(), registries, NOW, null);
    expect(!refused.ok && refused.error.code).toBe('CAMPAIGN_NOT_EDITABLE');
    expect(campaign.transition('pause', NOW, null).ok).toBe(true);
    expect(campaign.update(settings({ name: 'Paused edit' }), registries, NOW, null).ok).toBe(true);
  });
});

describe('Campaign transitions', () => {
  it('requires terms, a rule and an end date ahead before publishing', () => {
    const noTerms = created({ terms: '  ' });
    expect(noTerms.readiness(NOW)).toMatchObject({ ok: false, error: { code: 'CAMPAIGN_TERMS_REQUIRED' } });
    const noRules = created({ rules: { v: 1, rules: [] } });
    expect(noRules.transition('activate', NOW, null)).toMatchObject({ ok: false, error: { code: 'CAMPAIGN_RULES_REQUIRED' } });
    const over = created({ schedule: { ...settings().schedule, endsAt: new Date('2026-03-15T00:00:00Z') } });
    expect(over.transition('activate', NOW, null)).toMatchObject({ ok: false, error: { code: 'CAMPAIGN_SCHEDULE_ENDED' } });
  });

  it('publishes now or schedules, depending on the start', () => {
    const now = created();
    expect(now.publishEvent(NOW)).toBe('activate');
    const later = created({ schedule: { ...settings().schedule, startsAt: new Date('2026-05-01T00:00:00Z') } });
    expect(later.publishEvent(NOW)).toBe('schedule');
    expect(later.transition('activate', NOW, null)).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(later.transition('schedule', NOW, null).ok).toBe(true);
    expect(later.status).toBe('scheduled');
  });

  it('emits CampaignActivated, CampaignPaused and CampaignEnded with catalog payloads', () => {
    const campaign = created();
    const activated = campaign.transition('activate', NOW, null);
    expect(activated.ok && activated.value.events.map((e) => e.name)).toEqual(['CampaignActivated']);
    expect(activated.ok && activated.value.events[0]?.payload).toEqual({
      organizationId: ORG,
      campaignId: CAMPAIGN_ID,
      name: 'Festive bonanza',
      templateKey: null,
      startsAt: '2026-03-01T00:00:00.000Z',
      endsAt: '2026-12-31T00:00:00.000Z',
    });
    const paused = campaign.transition('pause', NOW, null);
    expect(paused.ok && paused.value.events.map((e) => e.name)).toEqual(['CampaignPaused']);
    const resumed = campaign.transition('resume', NOW, null);
    expect(resumed.ok && resumed.value.events.map((e) => e.name)).toEqual(['CampaignActivated']);
    const ended = campaign.transition('end', NOW, null, 'budget_exhausted');
    expect(ended.ok && ended.value.events[0]?.payload).toMatchObject({ reason: 'budget_exhausted', endedAt: NOW.toISOString() });
    expect(campaign.snapshot()).toMatchObject({ status: 'ended', endedReason: 'budget_exhausted', endedAt: NOW });
    const archived = campaign.transition('archive', NOW, null);
    expect(archived.ok && archived.value.events).toEqual([]);
  });

  it('refuses to resume after the end date', () => {
    const campaign = created();
    campaign.transition('activate', NOW, null);
    campaign.transition('pause', NOW, null);
    expect(campaign.transition('resume', new Date('2027-01-01T00:00:00Z'), null)).toMatchObject({
      ok: false,
      error: { code: 'CAMPAIGN_SCHEDULE_ENDED' },
    });
  });
});

describe('Campaign.dueTransition (ScheduleTick)', () => {
  const at = (iso: string) => new Date(iso);

  it('starts a scheduled campaign at its start and cancels one whose window passed', () => {
    const later = created({ schedule: { ...settings().schedule, startsAt: at('2026-05-01T00:00:00Z') } });
    later.transition('schedule', NOW, null);
    expect(later.dueTransition(NOW)).toBeNull();
    expect(later.dueTransition(at('2026-05-01T00:00:00Z'))).toEqual({ event: 'activate', reason: null });
    expect(later.dueTransition(at('2027-01-01T00:00:00Z'))).toEqual({ event: 'end', reason: 'schedule' });
  });

  it('ends active campaigns on schedule, budget or cap', () => {
    const budgeted = created({ budget: inr(200), issuanceCap: 2 });
    budgeted.transition('activate', NOW, null);
    expect(budgeted.dueTransition(NOW)).toBeNull();
    budgeted.recordAward(inr(100), NOW);
    expect(budgeted.dueTransition(NOW)).toBeNull();
    budgeted.recordAward(inr(100), NOW);
    expect(budgeted.dueTransition(NOW)).toEqual({ event: 'end', reason: 'budget_exhausted' });
    budgeted.releaseAward(inr(100), NOW);
    expect(budgeted.snapshot()).toMatchObject({ issuedCount: 1 });
    expect(budgeted.dueTransition(NOW)).toBeNull();
    const capped = created({ issuanceCap: 1 });
    capped.transition('activate', NOW, null);
    capped.recordAward(inr(0), NOW);
    expect(capped.dueTransition(NOW)).toEqual({ event: 'end', reason: 'issuance_cap' });
    expect(capped.dueTransition(at('2027-01-01T00:00:00Z'))).toEqual({ event: 'end', reason: 'schedule' });
  });

  it('never releases below zero', () => {
    const campaign = created();
    campaign.releaseAward(inr(50), NOW);
    expect(campaign.snapshot()).toMatchObject({ issuedCount: 0 });
    expect(campaign.snapshot().spent.isZero()).toBe(true);
    campaign.addSpend(inr(25), NOW);
    expect(campaign.snapshot().spent.equals(inr(25))).toBe(true);
    expect(campaign.withVersion(7).snapshot().version).toBe(7);
    expect(campaign.rules).toEqual(SIMPLE_RULES);
  });
});
