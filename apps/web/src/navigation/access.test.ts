import { describe, expect, it } from 'vitest';
import { activeItemKey, featuresUsedBy, hrefFor, visibleGroups } from './access';
import { isKnownAccountPath, isKnownAdminPath, isKnownPublicPath } from './areas';
import {
  DASHBOARD_CREATE_ACTIONS,
  DASHBOARD_ITEMS,
  DASHBOARD_NAV,
  dashboardRecordHref,
  isDashboardRecordKind,
  isKnownDashboardPath,
} from './dashboard';

describe('dashboard navigation access', () => {
  it('shows everything to owners and locks features outside the plan', () => {
    const groups = visibleGroups(DASHBOARD_NAV, { permissions: '*', features: { pos: true } });
    const items = groups.flatMap((group) => group.items);
    expect(items).toHaveLength(DASHBOARD_ITEMS.length);
    expect(items.find((item) => item.key === 'pos')?.state).toBe('available');
    expect(items.find((item) => item.key === 'draws')?.state).toBe('locked');
  });

  it('hides what a cashier may not open and drops empty groups', () => {
    const cashier = [
      'product.view',
      'inventory.view',
      'customer.view',
      'customer.manage',
      'invoice.view',
      'invoice.create',
      'invoice.issue',
      'payment.record',
      'pos.use',
      'voucher.redeem',
      'order.view',
      'order.manage',
      'file.upload',
    ];
    const groups = visibleGroups(DASHBOARD_NAV, { permissions: cashier, features: {} });
    const keys = groups.flatMap((group) => group.items.map((item) => item.key));
    expect(keys).toEqual(
      expect.arrayContaining(['home', 'invoices', 'pos', 'orders', 'customers', 'products']),
    );
    expect(keys).not.toContain('billing');
    expect(keys).not.toContain('audit');
    expect(groups.map((group) => group.key)).not.toContain('finance');
  });

  it('lists the plan features the sidebar depends on, once each', () => {
    const features = featuresUsedBy([...DASHBOARD_ITEMS, ...DASHBOARD_CREATE_ACTIONS]);
    expect(features).toEqual(expect.arrayContaining(['pos', 'lucky_draws', 'accounting.full']));
    expect(new Set(features).size).toBe(features.length);
  });

  it('matches the most specific item for a path', () => {
    expect(activeItemKey(DASHBOARD_ITEMS, '')).toBe('home');
    expect(activeItemKey(DASHBOARD_ITEMS, '/sales/invoices/42')).toBe('invoices');
    expect(activeItemKey(DASHBOARD_ITEMS, 'accounting/banking/abc/reconcile')).toBe('banking');
    expect(activeItemKey(DASHBOARD_ITEMS, 'accounting/journals')).toBe('accounting');
    expect(activeItemKey(DASHBOARD_ITEMS, 'nowhere')).toBeUndefined();
  });

  it('builds hrefs below the area root', () => {
    expect(hrefFor('/app/acme', null)).toBe('/app/acme');
    expect(hrefFor('/app/acme', 'sales/invoices')).toBe('/app/acme/sales/invoices');
  });
});

describe('known paths for the "coming in this build" catch-alls', () => {
  it('accepts registered destinations and pages below them, 404s the rest', () => {
    expect(isKnownDashboardPath(['products'])).toBe(true);
    expect(isKnownDashboardPath(['products', '42', 'edit'])).toBe(true);
    expect(isKnownDashboardPath(['sales', 'invoices', 'new'])).toBe(true);
    expect(isKnownDashboardPath(['secret'])).toBe(false);
    expect(isKnownAccountPath(['wallet', 'v1'])).toBe(true);
    expect(isKnownAccountPath(['admin'])).toBe(false);
    expect(isKnownAdminPath(['health'])).toBe(true);
    expect(isKnownPublicPath(['pricing'])).toBe(true);
    expect(isKnownPublicPath(['wp-admin'])).toBe(false);
  });
});

describe('records found by dashboard search', () => {
  it('open below their registered area, which the catch-all knows', () => {
    const href = dashboardRecordHref('acme', 'invoice', 'f0e1');
    expect(href).toBe('/app/acme/sales/invoices/f0e1');
    expect(isKnownDashboardPath(href.split('/').slice(3))).toBe(true);
    expect(dashboardRecordHref('acme', 'campaign', 'c 1')).toBe('/app/acme/campaigns/c%201');
  });

  it('recognises only the search kinds', () => {
    expect(isDashboardRecordKind('customer')).toBe(true);
    expect(isDashboardRecordKind('toString')).toBe(false);
  });
});
