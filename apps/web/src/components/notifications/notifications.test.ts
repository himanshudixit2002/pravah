import { describe, expect, it } from 'vitest';
import { webPathForDeepLink } from './deep-link';
import { markAllReadInSnapshot, markReadInSnapshot, type InboxSnapshot } from './inbox-types';

const slugs: Record<string, string> = { 'org-1': 'chai-point' };
const slugFor = (id: string) => slugs[id];

describe('webPathForDeepLink', () => {
  it.each([
    ['/notifications', '/account/notifications'],
    ['/orders/o1', '/account/orders/o1'],
    ['/wallet/vouchers/v1', '/account/wallet/v1'],
    ['/draws/d1/winners/w1', '/draws/d1'],
    ['/purchases/i1', '/account/purchases/invoices/i1'],
    ['/business/org-1/claims/c1', '/app/chai-point/claims/c1'],
    ['/business/org-1/invoices/i1', '/app/chai-point/sales/invoices/i1'],
    ['/business/org-1/settings/billing', '/app/chai-point/billing'],
  ])('maps %s to %s', (deepLink, expected) => {
    expect(webPathForDeepLink(deepLink, slugFor)).toBe(expected);
  });

  it('returns null for unknown links and organizations the user cannot open', () => {
    expect(webPathForDeepLink('/somewhere/else', slugFor)).toBeNull();
    expect(webPathForDeepLink('/business/org-2/claims/c1', slugFor)).toBeNull();
    expect(webPathForDeepLink(null, slugFor)).toBeNull();
  });
});

const snapshot: InboxSnapshot = {
  items: [
    {
      id: 'a',
      organizationId: null,
      title: 'A',
      body: '',
      deepLink: null,
      readAt: null,
      createdAt: '2026-10-26T10:00:00Z',
    },
    {
      id: 'b',
      organizationId: null,
      title: 'B',
      body: '',
      deepLink: null,
      readAt: '2026-10-25T10:00:00Z',
      createdAt: '2026-10-25T09:00:00Z',
    },
    {
      id: 'c',
      organizationId: null,
      title: 'C',
      body: '',
      deepLink: null,
      readAt: null,
      createdAt: '2026-10-24T10:00:00Z',
    },
  ],
  nextCursor: null,
  unreadCount: 7,
};

describe('optimistic inbox updates', () => {
  it('marks only unread rows and lowers the badge by them', () => {
    const next = markReadInSnapshot(snapshot, new Set(['a', 'b']), '2026-10-26T12:00:00Z');
    expect(next.items.map((item) => item.readAt)).toEqual([
      '2026-10-26T12:00:00Z',
      '2026-10-25T10:00:00Z',
      null,
    ]);
    expect(next.unreadCount).toBe(6);
  });

  it('never drops the badge below zero and clears it on "mark all"', () => {
    expect(
      markReadInSnapshot({ ...snapshot, unreadCount: 0 }, new Set(['a']), 'now').unreadCount,
    ).toBe(0);
    const all = markAllReadInSnapshot(snapshot, '2026-10-26T12:00:00Z');
    expect(all.unreadCount).toBe(0);
    expect(all.items.every((item) => item.readAt !== null)).toBe(true);
  });
});
