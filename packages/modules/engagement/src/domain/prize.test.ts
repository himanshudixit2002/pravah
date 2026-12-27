import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Prize, type NewPrize } from './prize';

const NOW = new Date('2026-11-01T10:00:00.000Z');
const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

function newPrize(overrides: Partial<NewPrize> = {}): NewPrize {
  return {
    id: asId('10000000-0000-4000-8000-000000000001'),
    organizationId: ORG,
    name: '  Smart watch  ',
    value: Money.of(250_000, 'INR'),
    costSource: 'cash',
    fulfilmentMethods: ['delivery', 'pickup', 'delivery'],
    stock: 3,
    now: NOW,
    ...overrides,
  };
}

function created(overrides: Partial<NewPrize> = {}): Prize {
  const r = Prize.create(newPrize(overrides));
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

describe('Prize', () => {
  it('normalises its fields and computes claim deadlines from the window', () => {
    const prize = created({ claimWindowDays: 10 });
    const s = prize.snapshot();
    expect(s.name).toBe('Smart watch');
    expect(s.fulfilmentMethods).toEqual(['pickup', 'delivery']);
    expect(s.version).toBe(1);
    expect(prize.claimDeadline(NOW).toISOString()).toBe('2026-11-11T10:00:00.000Z');
    expect(prize.offers('pickup')).toBe(true);
  });

  it('refuses invalid prizes', () => {
    const code = (o: Partial<NewPrize>) => {
      const r = Prize.create(newPrize(o));
      return r.ok ? 'ok' : `${r.error.code}:${String(r.error.details.field)}`;
    };
    expect(code({ name: ' ' })).toBe('VALIDATION_FAILED:name');
    expect(code({ value: Money.of(-1, 'INR') })).toBe('VALIDATION_FAILED:value');
    expect(code({ costSource: 'inventory' })).toBe('VALIDATION_FAILED:productId');
    expect(code({ fulfilmentMethods: [] })).toBe('VALIDATION_FAILED:fulfilmentMethods');
    expect(code({ claimWindowDays: 0 })).toBe('VALIDATION_FAILED:claimWindowDays');
    expect(code({ stock: -1 })).toBe('VALIDATION_FAILED:stock');
    expect(code({ costSource: 'inventory', productId: 'p1' })).toBe('ok');
  });

  it('adjusts, awards and releases stock without going negative', () => {
    const prize = created();
    expect(prize.adjustStock(2, NOW).ok).toBe(true);
    expect(prize.stock).toBe(5);
    const below = prize.adjustStock(-6, NOW);
    expect(!below.ok && below.error.code).toBe('PRIZE_STOCK_INSUFFICIENT');
    expect(prize.adjustStock(0, NOW).ok).toBe(false);
    expect(prize.award(5, NOW).ok).toBe(true);
    const none = prize.award(1, NOW);
    expect(!none.ok && none.error.code).toBe('PRIZE_STOCK_INSUFFICIENT');
    prize.release(1, NOW);
    expect(prize.stock).toBe(1);
  });

  it('updates catalog fields, keeps the currency and stops awarding when inactive', () => {
    const prize = created();
    expect(prize.update({ name: 'Watch', isActive: false }, NOW).ok).toBe(true);
    expect(prize.snapshot().name).toBe('Watch');
    const award = prize.award(1, NOW);
    expect(!award.ok && award.error.code).toBe('PRIZE_INACTIVE');
    const currency = prize.update({ value: Money.of(100, 'USD') }, NOW);
    expect(!currency.ok && currency.error.details.field).toBe('value');
  });
});
