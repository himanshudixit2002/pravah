import { type KpiCardDto } from '@pravah/reporting';
import { describe, expect, it } from 'vitest';
import { basisPointsToPercent, toKpiView } from './kpi-view';

const card = (patch: Partial<KpiCardDto>): KpiCardDto => ({
  key: 'sales',
  unit: 'money',
  currency: 'INR',
  value: '12345650',
  previous: '10973911',
  deltaBasisPoints: '1250',
  direction: 'up',
  sparkline: ['100', '250', '0'],
  unavailableReason: null,
  ...patch,
});

describe('toKpiView', () => {
  it('keeps money in minor units and turns basis points into a one-decimal percentage', () => {
    expect(toKpiView(card({}), 'INR')).toEqual({
      key: 'sales',
      unit: 'money',
      currency: 'INR',
      value: 12345650,
      deltaPercent: 12.5,
      trend: 'up',
      invert: false,
      sparkline: [100, 250, 0],
      unavailableReason: null,
    });
  });

  it('marks costs as lower-is-better and keeps unavailable cards empty', () => {
    const expenses = toKpiView(card({ key: 'expenses', direction: 'down', deltaBasisPoints: '-333' }), 'INR');
    expect(expenses).toMatchObject({ invert: true, deltaPercent: -3.3, trend: 'down' });
    const cash = toKpiView(
      card({ key: 'cashAndBank', value: null, previous: null, deltaBasisPoints: null, direction: null, sparkline: [], unavailableReason: 'no_source', currency: null }),
      'INR',
    );
    expect(cash).toMatchObject({ value: null, deltaPercent: null, trend: null, unavailableReason: 'no_source', currency: 'INR' });
  });

  it('rounds basis points to one decimal', () => {
    expect(basisPointsToPercent('5')).toBe(0.1);
    expect(basisPointsToPercent('-15')).toBe(-0.1);
    expect(basisPointsToPercent('0')).toBe(0);
  });
});
