/**
 * Load test of Pravah's public, anonymous web routes (docs/briefs/web-public.md), for the plan in
 * docs/launch-checklist.md. Runs with k6 (https://k6.io), which is not a project dependency:
 *
 *   k6 run scripts/load/k6-public.js                                   # smoke: 1 user, 1 minute
 *   k6 run -e SCENARIO=load -e BASE_URL=https://staging.example.in scripts/load/k6-public.js
 *   k6 run -e SCENARIO=spike -e BUSINESS_SLUG=... -e PRODUCT_SLUG=... scripts/load/k6-public.js
 *
 * Environment variables (routes whose parameters are missing are left out of the mix, and setup()
 * lists them):
 *   BASE_URL        origin to test, default http://localhost:3000 (a production build: `next start`)
 *   SCENARIO        smoke | load | spike | soak, default smoke
 *   TARGET_RPS      requests per second at the plateau of `load` and `soak`, default 20
 *   BUSINESS_SLUG   a seeded storefront slug          (/b/[slug], /b/[slug]/winners)
 *   PRODUCT_SLUG    a product of that storefront      (/b/[slug]/p/[productSlug])
 *   CAMPAIGN_ID     a live campaign of that storefront (/b/[slug]/offers/[campaignId])
 *   CATEGORY_KEY    a category key, default cafe      (/c/[categoryKey])
 *   DRAW_ID         a completed draw                  (/draws/[drawId], /draws/[drawId]/verify)
 *
 * Never point it at production without telling the team: it is real traffic.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const SCENARIO = __ENV.SCENARIO || 'smoke';
const TARGET_RPS = Number(__ENV.TARGET_RPS || 20);
const BUSINESS = __ENV.BUSINESS_SLUG || '';
const PRODUCT = __ENV.PRODUCT_SLUG || '';
const CAMPAIGN = __ENV.CAMPAIGN_ID || '';
const CATEGORY = __ENV.CATEGORY_KEY || 'cafe';
const DRAW = __ENV.DRAW_ID || '';

/** Typical anonymous searches, English and Hindi. */
const SEARCH_TERMS = ['chai', 'salon near me', 'bakery', 'kirana', 'mobile repair', 'मिठाई'];

/**
 * The public routes with their share of traffic (weights sum to 100) and the parameters they need.
 * `kind` decides the latency threshold: server-rendered pages or small generated files.
 */
const ROUTES = [
  { name: '/', kind: 'page', weight: 24, path: () => '/' },
  { name: '/businesses', kind: 'page', weight: 10, path: () => '/businesses' },
  {
    name: '/search',
    kind: 'page',
    weight: 10,
    path: (i) => `/search?q=${encodeURIComponent(SEARCH_TERMS[i % SEARCH_TERMS.length])}`,
  },
  { name: '/c/[categoryKey]', kind: 'page', weight: 5, path: () => `/c/${CATEGORY}` },
  { name: '/b/[slug]', kind: 'page', weight: 18, needs: [BUSINESS], path: () => `/b/${BUSINESS}` },
  {
    name: '/b/[slug]/p/[productSlug]',
    kind: 'page',
    weight: 12,
    needs: [BUSINESS, PRODUCT],
    path: () => `/b/${BUSINESS}/p/${PRODUCT}`,
  },
  {
    name: '/b/[slug]/offers/[campaignId]',
    kind: 'page',
    weight: 5,
    needs: [BUSINESS, CAMPAIGN],
    path: () => `/b/${BUSINESS}/offers/${CAMPAIGN}`,
  },
  {
    name: '/b/[slug]/winners',
    kind: 'page',
    weight: 2,
    needs: [BUSINESS],
    path: () => `/b/${BUSINESS}/winners`,
  },
  { name: '/winners', kind: 'page', weight: 3, path: () => '/winners' },
  { name: '/draws/[drawId]', kind: 'page', weight: 2, needs: [DRAW], path: () => `/draws/${DRAW}` },
  {
    name: '/draws/[drawId]/verify',
    kind: 'page',
    weight: 1,
    needs: [DRAW],
    path: () => `/draws/${DRAW}/verify`,
  },
  { name: '/claim', kind: 'page', weight: 3, path: () => '/claim' },
  { name: '/pricing', kind: 'page', weight: 3, path: () => '/pricing' },
  { name: '/sitemap.xml', kind: 'file', weight: 1, path: () => '/sitemap.xml' },
  { name: '/robots.txt', kind: 'file', weight: 1, path: () => '/robots.txt' },
];

const ACTIVE = ROUTES.filter((r) => (r.needs || []).every((value) => value !== ''));

/** One slot per weight point, so iteration numbers map onto the mix without Math.random. */
const SLOTS = [];
for (const route of ACTIVE) {
  for (let i = 0; i < route.weight; i += 1) SLOTS.push(route);
}

const SCENARIOS = {
  smoke: { executor: 'constant-vus', vus: 1, duration: '1m' },
  load: {
    executor: 'ramping-arrival-rate',
    startRate: 1,
    timeUnit: '1s',
    preAllocatedVUs: 50,
    maxVUs: 300,
    stages: [
      { target: TARGET_RPS, duration: '3m' },
      { target: TARGET_RPS, duration: '10m' },
      { target: 0, duration: '1m' },
    ],
  },
  spike: {
    executor: 'ramping-arrival-rate',
    startRate: 1,
    timeUnit: '1s',
    preAllocatedVUs: 100,
    maxVUs: 600,
    stages: [
      { target: TARGET_RPS, duration: '1m' },
      { target: TARGET_RPS * 5, duration: '30s' },
      { target: TARGET_RPS * 5, duration: '2m' },
      { target: TARGET_RPS, duration: '30s' },
      { target: 0, duration: '1m' },
    ],
  },
  soak: {
    executor: 'constant-arrival-rate',
    rate: TARGET_RPS,
    timeUnit: '1s',
    duration: '2h',
    preAllocatedVUs: 50,
    maxVUs: 300,
  },
};

if (!SCENARIOS[SCENARIO]) {
  throw new Error(`Unknown SCENARIO "${SCENARIO}": use ${Object.keys(SCENARIOS).join(', ')}`);
}

export const options = {
  scenarios: { [SCENARIO]: SCENARIOS[SCENARIO] },
  // Server-side budgets that leave room for the SPEC's LCP < 2.5 s on a mid-range phone.
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{kind:page}': ['p(95)<800', 'p(99)<1500'],
    'http_req_duration{kind:file}': ['p(95)<300'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const skipped = ROUTES.filter((r) => !ACTIVE.includes(r)).map((r) => r.name);
  if (skipped.length > 0) {
    console.warn(`Skipping routes without parameters: ${skipped.join(', ')}`);
  }
  const probe = http.get(`${BASE_URL}/robots.txt`, { tags: { name: 'setup' } });
  if (probe.status !== 200) {
    throw new Error(`${BASE_URL}/robots.txt answered ${probe.status}: is the app running?`);
  }
  return { routes: ACTIVE.length };
}

export default function () {
  // __VU and __ITER are k6 globals: spread users over the slots, then walk the mix.
  const index = (__VU * 31 + __ITER) % SLOTS.length;
  const route = SLOTS[index];
  const response = http.get(`${BASE_URL}${route.path(__ITER)}`, {
    tags: { name: route.name, kind: route.kind },
    headers: { 'Accept-Language': index % 4 === 0 ? 'hi-IN,hi;q=0.9' : 'en-IN,en;q=0.9' },
  });
  check(response, {
    'status is 200': (r) => r.status === 200,
    'body is not empty': (r) => typeof r.body === 'string' && r.body.length > 0,
    'pages are HTML': (r) =>
      route.kind !== 'page' || String(r.headers['Content-Type'] || '').includes('text/html'),
  });
  if (SCENARIO === 'smoke') sleep(1);
}
