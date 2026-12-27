import { expect, test } from '@playwright/test';

/**
 * Shell smoke test: the public, design and sign-in pages render, protected areas redirect, the
 * security headers and the CSP nonce are in place, and nothing violates the CSP. Needs no seed
 * data (only the local Supabase stack for the session check).
 */

test('home renders the hero, header and footer', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Pravah/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Everything flows from one dashboard',
  );
  await expect(page.getByRole('search')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toContainText('Made in India');
});

test('design playground renders the component catalog', async ({ page }) => {
  await page.goto('/design');
  await expect(page.getByRole('heading', { level: 1, name: 'Design playground' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Actions' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Button' }).first()).toBeVisible();
});

test('sign-in page renders', async ({ page }) => {
  const response = await page.goto('/sign-in');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to Pravah' })).toBeVisible();
});

test('protected areas send visitors to sign-in and come back afterwards', async ({ page }) => {
  await page.goto('/app/acme/products');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp%2Facme%2Fproducts$/);
});

test('security headers and a per-request CSP nonce are present', async ({ request }) => {
  const first = await request.get('/');
  const second = await request.get('/');
  const headers = first.headers();
  const csp = headers['content-security-policy'] ?? '';
  expect(csp).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=]+'[^;]*'strict-dynamic'/);
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("frame-ancestors 'self'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['x-frame-options']).toBe('SAMEORIGIN');
  expect(headers['strict-transport-security']).toContain('max-age=');
  expect(headers['permissions-policy']).toContain('camera=(self)');
  expect(headers['x-powered-by']).toBeUndefined();

  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
  expect(nonce).toBeTruthy();
  expect(second.headers()['content-security-policy']).not.toContain(`'nonce-${nonce}'`);
});

test("every script of a page carries that response's nonce", async ({ request }) => {
  for (const path of ['/', '/design', '/sign-in']) {
    const response = await request.get(path);
    const csp = response.headers()['content-security-policy'] ?? '';
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce, path).toBeTruthy();
    const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? [];
    expect(scripts.length, path).toBeGreaterThan(0);
    for (const script of scripts) expect(script, path).toContain(`nonce="${nonce}"`);
  }
});

test('pages load without CSP violations or console errors', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  for (const path of ['/', '/design', '/sign-in']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  expect(problems).toEqual([]);
});

test('the language follows the browser and is remembered', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'hi-IN' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('सब कुछ एक डैशबोर्ड से');
  const cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.name === 'NEXT_LOCALE')?.value).toBe('hi-IN');
  await context.close();
});

test('health endpoint reports the database', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    status: 'ok',
    checks: { database: { status: 'ok' } },
  });
});
