import { expect, test, type Page } from '@playwright/test';

/**
 * Company surface journeys (item 22) against `next start` and the local Supabase stack.
 *
 * Fixture dependency: the demo seed (item 18, `pnpm db:seed`), which creates the owner account
 * `owner.chaipoint@pravah.demo` / `Pravah@12345` of the "Chai Point" café (slug `chai-point`) with
 * invoices, so the dashboard KPIs have data. This spec cannot pass before the seed exists. Every
 * write uses a timestamped name or address, so the spec can run repeatedly.
 */

const OWNER = { email: 'owner.chaipoint@pravah.demo', password: 'Pravah@12345' };
const BASE = '/app/chai-point';

async function signInAsOwner(page: Page): Promise<void> {
  await page.goto(`/sign-in?next=${encodeURIComponent(BASE)}`);
  await page.getByLabel('Email', { exact: true }).fill(OWNER.email);
  await page.locator('input[autocomplete="current-password"]').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}$`));
}

test.beforeEach(async ({ page }) => {
  await signInAsOwner(page);
});

test('the dashboard home shows the KPI cards from the seeded invoices', async ({ page }) => {
  const figures = page.getByRole('region', { name: 'Key figures' });
  await expect(figures).toBeVisible();
  await expect(figures.getByText('Sales', { exact: true })).toBeVisible();
  await expect(figures.getByText('Collections', { exact: true })).toBeVisible();
  // Seeded sales are in rupees with Indian digit grouping.
  await expect(figures.getByText(/₹[\d,]+/).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tasks and alerts' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Compare period' }).click();
  await page.getByRole('option', { name: 'This fiscal year' }).click();
  await expect(page).toHaveURL(/period=ytd/);
});

test('invites a team member by email', async ({ page }) => {
  const email = `cashier.${Date.now()}@example.com`;
  await page.goto(`${BASE}/team`);
  await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
  await page.getByRole('button', { name: 'Invite member' }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite a team member' });
  await dialog.getByLabel('Email address').fill(email);
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${email}`)).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
});

test('creates a custom role from the permission catalog', async ({ page }) => {
  const name = `Billing desk ${Date.now()}`;
  await page.goto(`${BASE}/team/roles`);
  await page.getByRole('link', { name: 'Create role' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Create a role' })).toBeVisible();
  await page.getByLabel('Role name').fill(name);
  await page.getByRole('checkbox', { name: /^Create draft invoices/ }).click();
  await page.getByRole('checkbox', { name: /^Record customer payments/ }).click();
  await page.getByRole('button', { name: 'Create role' }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}/team/roles$`));
  await expect(page.getByText(name)).toBeVisible();
});

test('changes the invoice prefix and sees the preview', async ({ page }) => {
  const prefix = `S${String(Date.now()).slice(-4)}`;
  await page.goto(`${BASE}/settings`);
  const invoices = page.getByRole('group', { name: 'Invoices' });
  const field = invoices.getByLabel('Prefix');
  await field.fill(prefix);
  await expect(invoices.getByText(new RegExp(`^${prefix}/\\d{4}(-\\d{2})?/0001$`))).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('group', { name: 'Invoices' }).getByLabel('Prefix')).toHaveValue(prefix);
});

test('opens billing and sees a usage meter for every plan limit', async ({ page }) => {
  await page.goto(`${BASE}/billing`);
  await expect(page.getByRole('heading', { level: 1, name: 'Billing' })).toBeVisible();
  for (const limit of ['Locations', 'Staff', 'Products', 'Invoices per month', 'Active campaigns']) {
    await expect(page.getByRole('progressbar', { name: limit })).toBeVisible();
  }
  await expect(page.getByRole('heading', { level: 2, name: 'Plans' })).toBeVisible();
});
