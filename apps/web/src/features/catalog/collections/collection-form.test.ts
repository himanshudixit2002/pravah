import { describe, expect, it } from 'vitest';
import { CollectionFormSchema, collectionToForm, emptyCollectionForm, windowOf } from './collection-form';
import { windowState } from './collection-window';
import { dayIn, nextDay, previousDay, startOfDayIn } from './zoned-date';

describe('zoned dates', () => {
  it('finds the instant a day starts in a time zone, daylight saving included', () => {
    expect(startOfDayIn({ year: 2026, month: 11, day: 1 }, 'Asia/Kolkata')).toBe('2026-10-31T18:30:00.000Z');
    expect(startOfDayIn({ year: 2026, month: 3, day: 8 }, 'America/New_York')).toBe('2026-03-08T05:00:00.000Z');
    expect(startOfDayIn({ year: 2026, month: 3, day: 9 }, 'America/New_York')).toBe('2026-03-09T04:00:00.000Z');
  });

  it('finds the day an instant falls on and steps across month and year ends', () => {
    expect(dayIn('2026-10-31T18:30:00.000Z', 'Asia/Kolkata')).toEqual({ year: 2026, month: 11, day: 1 });
    expect(dayIn('2026-10-31T18:29:59.000Z', 'Asia/Kolkata')).toEqual({ year: 2026, month: 10, day: 31 });
    expect(nextDay({ year: 2026, month: 12, day: 31 })).toEqual({ year: 2027, month: 1, day: 1 });
    expect(previousDay({ year: 2026, month: 3, day: 1 })).toEqual({ year: 2026, month: 2, day: 28 });
  });
});

describe('collection form', () => {
  it('stores an inclusive day range as [start of first day, start of the day after the last)', () => {
    const window = windowOf(
      { from: new Date(2026, 10, 1), until: new Date(2026, 10, 7) },
      'Asia/Kolkata',
    );
    expect(window).toEqual({
      visibleFrom: '2026-10-31T18:30:00.000Z',
      visibleUntil: '2026-11-07T18:30:00.000Z',
    });
    expect(windowOf({ from: null, until: null }, 'Asia/Kolkata')).toEqual({ visibleFrom: null, visibleUntil: null });
  });

  it('reads a stored window back as the same days', () => {
    const values = collectionToForm(
      {
        id: 'c1',
        name: 'Diwali',
        slug: 'diwali',
        description: null,
        visibleFrom: '2026-10-31T18:30:00.000Z',
        visibleUntil: '2026-11-07T18:30:00.000Z',
        isVisible: false,
        isFeatured: true,
        productIds: ['p1'],
        version: 2,
      },
      'Asia/Kolkata',
    );
    expect(values.from).toEqual(new Date(2026, 10, 1));
    expect(values.until).toEqual(new Date(2026, 10, 7));
    expect(values.description).toBe('');
  });

  it('refuses a window that ends before it starts', () => {
    const parsed = CollectionFormSchema.safeParse({
      ...emptyCollectionForm(),
      name: 'Monsoon',
      from: new Date(2026, 6, 10),
      until: new Date(2026, 6, 1),
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({ path: ['until'], message: 'CATALOG_INVALID_VISIBILITY_WINDOW' });
  });

  it('describes where now falls in a window', () => {
    const window = { visibleFrom: '2026-11-01T00:00:00.000Z', visibleUntil: '2026-11-08T00:00:00.000Z' };
    expect(windowState(window, '2026-10-31T23:59:59.000Z')).toBe('scheduled');
    expect(windowState(window, '2026-11-03T00:00:00.000Z')).toBe('live');
    expect(windowState(window, '2026-11-08T00:00:00.000Z')).toBe('ended');
    expect(windowState({ visibleFrom: null, visibleUntil: null }, '2026-11-03T00:00:00.000Z')).toBe('always');
  });
});
