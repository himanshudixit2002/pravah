import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { eligibilityProblem, validateCompliance, DEFAULT_COMPLIANCE } from './compliance';
import { Draw, isoDateIn, type NewDraw } from './draw';
import { drawStatusMachine } from './draw-status';
import { countdownOf, revealSequence } from './reveal';
import { stockNeededByPrize, validateTiers } from './tiers';

const NOW = new Date('2026-11-01T10:00:00.000Z');
const LATER = new Date('2026-11-15T14:30:00.000Z');
const HASH = 'a'.repeat(64);
const PRIZE_A = asId<'PrizeId'>('10000000-0000-4000-8000-00000000000a');
const PRIZE_B = asId<'PrizeId'>('10000000-0000-4000-8000-00000000000b');

function newDraw(overrides: Partial<NewDraw> = {}): NewDraw {
  return {
    id: asId('20000000-0000-4000-8000-000000000001'),
    organizationId: asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    campaignId: asId('30000000-0000-4000-8000-000000000001'),
    name: 'Diwali bumper draw',
    mode: 'scheduled',
    scheduledAt: LATER,
    entriesCloseAt: new Date('2026-11-15T12:00:00.000Z'),
    compliance: { ...DEFAULT_COMPLIANCE, terms: 'One entry per ₹500.' },
    tiers: [
      {
        id: asId('40000000-0000-4000-8000-000000000001'),
        tierNo: 1,
        name: 'Bumper',
        prizeId: PRIZE_A,
        winnerCount: 1,
        alternateCount: 2,
      },
      {
        id: asId('40000000-0000-4000-8000-000000000002'),
        tierNo: 2,
        name: 'Runner-up',
        prizeId: PRIZE_B,
        winnerCount: 3,
        alternateCount: 1,
      },
    ],
    now: NOW,
    ...overrides,
  };
}

function draft(overrides: Partial<NewDraw> = {}): Draw {
  const r = Draw.create(newDraw(overrides));
  if (!r.ok) throw new Error(`${r.error.code} ${JSON.stringify(r.error.details)}`);
  return r.value;
}

describe('Draw lifecycle', () => {
  it('defaults the entropy to the ISO date of the draw in its time zone', () => {
    const d = draft();
    expect(d.entropy).toEqual({ source: 'draw_date', value: '2026-11-15' });
    expect(isoDateIn(new Date('2026-11-14T20:00:00.000Z'), 'Asia/Kolkata')).toBe('2026-11-15');
    const announced = draft({ entropyValue: ' Sensex close 14 Nov ' });
    expect(announced.entropy).toEqual({ source: 'announced', value: 'Sensex close 14 Nov' });
  });

  it('walks draft → scheduled → committed → running → completed and emits the events', () => {
    const d = draft();
    expect(d.acceptsEntries(NOW)).toBe(true);
    expect(d.schedule(HASH, NOW).ok).toBe(true);
    expect(d.status).toBe('scheduled');
    expect(d.commit('b'.repeat(64), 12, new Date('2026-11-15T12:00:00.000Z')).ok).toBe(true);
    expect(d.acceptsEntries(new Date('2026-11-15T12:00:00.000Z'))).toBe(false);
    const early = d.start(new Date('2026-11-15T14:00:00.000Z'));
    expect(!early.ok && early.error.code).toBe('DRAW_NOT_DUE');
    expect(d.start(LATER).ok).toBe(true);
    const done = d.complete(
      [
        {
          rank: 1,
          entryId: asId('e1'),
          customerId: asId('c1'),
          tierNo: 1,
          isAlternate: false,
          winnerId: asId('w1'),
        },
        {
          rank: 2,
          entryId: asId('e2'),
          customerId: asId('c2'),
          tierNo: 1,
          isAlternate: true,
          winnerId: asId('w2'),
        },
      ],
      12,
      LATER,
    );
    expect(done.ok).toBe(true);
    const events = d.pullEvents();
    expect(events.map((e) => e.name)).toEqual(['DrawScheduled', 'DrawCompleted']);
    expect(events[0]?.payload).toMatchObject({
      seedCommitmentHash: HASH,
      entryListHash: 'b'.repeat(64),
    });
    expect(events[1]?.payload).toMatchObject({
      entryCount: 12,
      verificationPath: '/draws/20000000-0000-4000-8000-000000000001/verify',
      winners: [
        {
          winnerId: 'w1',
          prizeId: PRIZE_A,
          prizeTierId: '40000000-0000-4000-8000-000000000001',
          isAlternate: false,
        },
        { winnerId: 'w2', isAlternate: true },
      ],
    });
  });

  it('commits early by closing entries at that moment, and never without entries', () => {
    const d = draft();
    d.schedule(HASH, NOW);
    const none = d.commit('b'.repeat(64), 0, NOW);
    expect(!none.ok && none.error.code).toBe('DRAW_NO_ENTRIES');
    expect(d.commit('b'.repeat(64), 1, NOW).ok).toBe(true);
    expect(d.snapshot().entriesCloseAt).toEqual(NOW);
  });

  it('refuses scheduling without terms or with a malformed commitment, and edits after draft', () => {
    const noTerms = draft({ compliance: DEFAULT_COMPLIANCE });
    const r = noTerms.schedule(HASH, NOW);
    expect(!r.ok && r.error.code).toBe('DRAW_SCHEDULE_INVALID');
    const d = draft();
    expect(d.schedule('nope', NOW).ok).toBe(false);
    d.schedule(HASH, NOW);
    const edit = d.update({ name: 'Changed' }, NOW);
    expect(!edit.ok && edit.error.code).toBe('DRAW_NOT_EDITABLE');
  });

  it('validates schedule and tiers on create and update', () => {
    const past = Draw.create(
      newDraw({ scheduledAt: new Date('2026-10-01T00:00:00.000Z'), entriesCloseAt: undefined }),
    );
    expect(!past.ok && past.error.code).toBe('DRAW_SCHEDULE_INVALID');
    const closeAfter = Draw.create(
      newDraw({ entriesCloseAt: new Date('2026-11-16T00:00:00.000Z') }),
    );
    expect(!closeAfter.ok && closeAfter.error.code).toBe('DRAW_SCHEDULE_INVALID');
    const d = draft();
    expect(d.update({ scheduledAt: new Date('2026-11-20T10:00:00.000Z') }, NOW).ok).toBe(true);
    expect(d.entropy.value).toBe('2026-11-20');
    expect(d.snapshot().entriesCloseAt.toISOString()).toBe('2026-11-20T10:00:00.000Z');
    const badTier = d.update({ tiers: [] }, NOW);
    expect(!badTier.ok && badTier.error.code).toBe('DRAW_TIERS_INVALID');
  });

  it('cancels with a reason from any state before running', () => {
    const d = draft();
    expect(d.cancel('  ', NOW).ok).toBe(false);
    expect(d.cancel('Venue closed', NOW).ok).toBe(true);
    expect(d.pullEvents()[0]?.payload).toMatchObject({ reason: 'Venue closed' });
    expect(drawStatusMachine.canTransition('running', 'cancel')).toBe(false);
    expect(drawStatusMachine.isTerminal('completed')).toBe(true);
  });

  it('manual draws run any time after commit', () => {
    const d = draft({ mode: 'manual' });
    d.schedule(HASH, NOW);
    d.commit('b'.repeat(64), 3, NOW);
    expect(d.start(NOW).ok).toBe(true);
  });
});

describe('tiers, compliance, countdown and reveal', () => {
  it('sums the stock a prize needs across tiers and rejects blank tier names', () => {
    const tiers = newDraw().tiers.map((t) => ({ ...t, prizeId: PRIZE_A }));
    expect(stockNeededByPrize(tiers).get(PRIZE_A)).toBe(4);
    const blank = validateTiers([{ ...newDraw().tiers[0]!, name: ' ' }]);
    expect(!blank.ok && blank.error.code).toBe('DRAW_TIERS_INVALID');
  });

  it('checks compliance settings and entrant declarations', () => {
    expect(validateCompliance({ ...DEFAULT_COMPLIANCE, jurisdiction: 'india' }).ok).toBe(false);
    expect(
      validateCompliance({ ...DEFAULT_COMPLIANCE, eligibleRegions: ['MH', 'MH'] }),
    ).toMatchObject({
      ok: true,
      value: { eligibleRegions: ['MH'] },
    });
    const rules = { ...DEFAULT_COMPLIANCE, eligibleRegions: ['MH', 'KA'] };
    expect(eligibilityProblem(rules, { ageConfirmed: false, regionCode: 'MH' })).toBe('age');
    expect(eligibilityProblem(rules, { ageConfirmed: true, regionCode: 'dl' })).toBe('region');
    expect(eligibilityProblem(rules, { ageConfirmed: true, regionCode: 'ka' })).toBeNull();
  });

  it('counts down to the draw and reveals the top prize last', () => {
    expect(
      countdownOf('scheduled', LATER, new Date('2026-11-15T12:00:00.000Z'), NOW),
    ).toMatchObject({
      phase: 'open',
      secondsToDraw: 1_225_800,
    });
    expect(countdownOf('committed', LATER, LATER, LATER).phase).toBe('entries_closed');
    expect(countdownOf('running', LATER, LATER, LATER).phase).toBe('live');
    const steps = revealSequence([
      { rank: 1, tierNo: 1, tierName: 'Bumper', prizeName: 'Car', maskedName: 'Asha K.' },
      { rank: 3, tierNo: 2, tierName: 'Runner-up', prizeName: 'Watch', maskedName: 'Ravi S.' },
      { rank: 2, tierNo: 2, tierName: 'Runner-up', prizeName: 'Watch', maskedName: 'Meera I.' },
    ]);
    expect(steps.map((s) => [s.step, s.maskedName])).toEqual([
      [1, 'Meera I.'],
      [2, 'Ravi S.'],
      [3, 'Asha K.'],
    ]);
  });
});
