import {
  audienceOf,
  createDeepLinkConfig,
  organizationOf,
  parseDeepLink,
  resolveIncomingPath,
  routeForTarget,
  routeToPath,
  type DeepLinkTarget,
} from './deeplinks';

const ORDER = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const ORG = '11111111-2222-4333-8444-555555555555';
const CLAIM = 'aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee';
const TOKEN = 'ab'.repeat(24);
const config = createDeepLinkConfig('https://pravah.example');

function parse(input: string): DeepLinkTarget | null {
  return parseDeepLink(input, config);
}

describe('parseDeepLink: notification paths (notifications module deepLinks)', () => {
  it.each<[string, DeepLinkTarget]>([
    ['/notifications', { kind: 'inbox' }],
    [`/orders/${ORDER}`, { kind: 'order', orderId: ORDER }],
    [`/claims/${CLAIM}`, { kind: 'claim', claimId: CLAIM }],
    [`/wallet/vouchers/${ORDER}`, { kind: 'voucher', voucherId: ORDER }],
    [`/draws/${ORDER}`, { kind: 'draw', drawId: ORDER }],
    [`/draws/${ORDER}/winners/${CLAIM}`, { kind: 'winner', drawId: ORDER, winnerId: CLAIM }],
    [`/purchases/${ORDER}`, { kind: 'purchase', invoiceId: ORDER }],
    ['/settings/security', { kind: 'security' }],
    [`/invite/${TOKEN}`, { kind: 'invite', token: TOKEN }],
    [
      `/businesses/${ORG}/announcements/${CLAIM}`,
      { kind: 'announcement', organizationId: ORG, announcementId: CLAIM },
    ],
    [
      `/business/${ORG}/claims/${CLAIM}`,
      { kind: 'businessClaim', organizationId: ORG, claimId: CLAIM },
    ],
    [
      `/business/${ORG}/inventory/products/${ORDER}`,
      { kind: 'businessProduct', organizationId: ORG, productId: ORDER },
    ],
    [
      `/business/${ORG}/invoices/${ORDER}`,
      { kind: 'businessInvoice', organizationId: ORG, invoiceId: ORDER },
    ],
    [`/business/${ORG}/settings/billing`, { kind: 'businessBilling', organizationId: ORG }],
    [`/business/${ORG}/settings/team`, { kind: 'businessTeam', organizationId: ORG }],
  ])('%s', (path, expected) => {
    expect(parse(path)).toEqual(expected);
  });
});

describe('parseDeepLink: scheme and universal links', () => {
  it('reads pravah:// links with or without an empty host', () => {
    expect(parse(`pravah://orders/${ORDER}`)).toEqual({ kind: 'order', orderId: ORDER });
    expect(parse(`pravah:///orders/${ORDER}`)).toEqual({ kind: 'order', orderId: ORDER });
  });

  it('maps the web app public URLs on the configured origin and its www twin', () => {
    expect(parse('https://pravah.example/b/chai-point')).toEqual({
      kind: 'storefront',
      slug: 'chai-point',
    });
    expect(parse('https://www.pravah.example/b/chai-point/p/masala-chai')).toEqual({
      kind: 'product',
      slug: 'chai-point',
      productSlug: 'masala-chai',
    });
    expect(parse(`https://pravah.example/b/chai-point/offers/${ORDER}`)).toEqual({
      kind: 'campaign',
      slug: 'chai-point',
      campaignId: ORDER,
    });
    expect(parse(`https://pravah.example/draws/${ORDER}/verify`)).toEqual({
      kind: 'drawVerify',
      drawId: ORDER,
    });
    expect(parse('https://pravah.example/claim')).toEqual({ kind: 'claimEntry' });
    expect(parse('https://pravah.example/')).toEqual({ kind: 'home' });
  });

  it('decodes the search query and drops fragments', () => {
    expect(parse('https://pravah.example/search?q=masala+chai%20near%20me#top')).toEqual({
      kind: 'search',
      query: 'masala chai near me',
    });
    expect(parse('/search')).toEqual({ kind: 'search', query: null });
  });

  it('ignores other origins, dev-client URLs and anything malformed', () => {
    expect(parse('https://evil.example/b/chai-point')).toBeNull();
    expect(
      parse('exp+pravah://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081'),
    ).toBeNull();
    expect(parse('/orders/not-a-uuid')).toBeNull();
    expect(parse('/b/Not_A_Slug')).toBeNull();
    expect(parse(`/invite/${TOKEN.slice(2)}`)).toBeNull();
    expect(parse('/wallet')).toBeNull();
    expect(parse('chai-point')).toBeNull();
  });
});

describe('routes', () => {
  it('maps targets to the routes that exist and to URL paths', () => {
    expect(routeToPath(routeForTarget({ kind: 'storefront', slug: 'chai-point' }))).toBe(
      '/business/chai-point',
    );
    expect(
      routeToPath(routeForTarget({ kind: 'campaign', slug: 'chai-point', campaignId: ORDER })),
    ).toBe(`/business/chai-point?campaignId=${ORDER}`);
    expect(routeToPath(routeForTarget({ kind: 'claimEntry' }))).toBe('/scan');
    expect(routeToPath(routeForTarget({ kind: 'order', orderId: ORDER }))).toBe(
      `/purchases?orderId=${ORDER}`,
    );
    expect(routeToPath(routeForTarget({ kind: 'search', query: 'chai & samosa' }))).toBe(
      '/search?q=chai%20%26%20samosa',
    );
  });

  it('tells which mode and organization a target needs', () => {
    const businessTarget = parse(`/business/${ORG}/settings/team`);
    expect(businessTarget && audienceOf(businessTarget)).toBe('business');
    expect(businessTarget && organizationOf(businessTarget)).toBe(ORG);
    const announcement = parse(`/businesses/${ORG}/announcements/${CLAIM}`);
    expect(announcement && audienceOf(announcement)).toBe('customer');
    expect(announcement && organizationOf(announcement)).toBeNull();
    expect(audienceOf({ kind: 'draw', drawId: ORDER })).toBe('public');
  });

  it('rewrites incoming links for the router and passes unknown ones through', () => {
    expect(resolveIncomingPath(`pravah://draws/${ORDER}`, config)).toBe(`/draw/${ORDER}`);
    expect(resolveIncomingPath('https://pravah.example/b/chai-point', config)).toBe(
      '/business/chai-point',
    );
    expect(resolveIncomingPath('/something/else', config)).toBe('/something/else');
  });

  it('accepts no web origins when APP_URL is unusable', () => {
    expect(createDeepLinkConfig('not a url').webOrigins).toEqual([]);
    expect(parseDeepLink('https://pravah.example/b/chai-point', { webOrigins: [] })).toBeNull();
  });
});
