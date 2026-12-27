import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Finance surface journeys (item 25): accounting, reports and GST, against `next start` and the
 * local Supabase stack.
 *
 * Fixture dependency: the demo seed (item 18, `pnpm db:seed`). It must create the owner account
 * `owner.chaipoint@pravah.demo` / `Pravah@12345` of the "Chai Point" café (slug `chai-point`) on a
 * plan with full accounting, with the chart of accounts initialised, at least one bank account and
 * posted invoices and expenses in the current financial year (so the P&L has numbers to drill
 * into). This spec cannot pass before the seed exists. Every write uses a timestamped narration
 * (statement lines are de-duplicated by content) and the period lock is undone at the end, so the
 * spec can run repeatedly.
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

async function chooseOption(page: Page, combobox: Locator, name: RegExp) {
  await combobox.click();
  await page.getByRole('option', { name }).first().click();
}

test.beforeEach(async ({ page }) => {
  await signInAsOwner(page);
});

test('posts a balanced manual journal', async ({ page }) => {
  const narration = `E2E adjustment ${Date.now()}`;
  await page.goto(`${BASE}/accounting/journals/new`);
  await expect(page.getByRole('heading', { level: 1, name: 'New journal' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Narration' }).fill(narration);

  const first = page.getByRole('listitem', { name: 'Line 1' });
  const second = page.getByRole('listitem', { name: 'Line 2' });
  await chooseOption(
    page,
    first.getByRole('combobox', { name: 'Account' }),
    /Rent|Operating|Expense/i,
  );
  await chooseOption(page, second.getByRole('combobox', { name: 'Account' }), /Cash in Hand/);
  await page.getByRole('textbox', { name: 'Debit · Line 1' }).fill('1250');
  await expect(page.getByRole('status').filter({ hasText: 'Out of balance' })).toBeVisible();
  await page.getByRole('button', { name: 'Balance the last line' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Balanced' })).toBeVisible();

  await page.getByRole('button', { name: /^(Post journal|Submit for approval)$/ }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}/accounting/journals/[0-9a-f-]{36}$`));
  await expect(page.getByText(narration).first()).toBeVisible();
  await expect(page.getByText(/^(Posted|Waiting for approval)$/).first()).toBeVisible();
});

test('imports a CSV statement and matches a line', async ({ page }) => {
  const stamp = Date.now();
  const narration = `E2E SMS CHARGES ${stamp}`;
  const csv = [
    'Txn Date,Description,Withdrawal Amt,Deposit Amt,Closing Balance',
    `01/10/2026,${narration},59.00,,10000.00`,
    `02/10/2026,E2E NEFT ${stamp},,1500.00,11500.00`,
  ].join('\n');

  await page.goto(`${BASE}/accounting/banking/import`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Import bank statement' }),
  ).toBeVisible();
  await page.getByLabel('Browse statement file').setInputFiles({
    name: `statement-${stamp}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await expect(page.getByRole('heading', { name: 'Match the columns' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Transaction date' })).toHaveText(/Txn Date/);
  await page.getByRole('button', { name: 'Preview import' }).click();
  await expect(page.getByRole('heading', { name: 'Check the lines' })).toBeVisible();
  await page.getByRole('button', { name: 'Import 2 lines' }).click();
  await expect(page.getByText('2 lines imported')).toBeVisible();

  await page.getByRole('link', { name: 'Match lines now' }).click();
  await expect(page).toHaveURL(/\/accounting\/banking\/[0-9a-f-]{36}\/reconcile$/);
  await page.getByRole('button', { name: new RegExp(narration) }).click();
  await chooseOption(
    page,
    page.getByRole('combobox', { name: 'Account' }),
    /Bank Charges|Expense/i,
  );
  await page.getByRole('button', { name: 'Create entry and match' }).click();
  await expect(page.getByText('Entry created and matched')).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(narration) })).toBeHidden();
});

test('locks a month and sees the locked badge', async ({ page }) => {
  await page.goto(`${BASE}/accounting/periods`);
  await expect(page.getByRole('heading', { level: 1, name: 'Periods' })).toBeVisible();
  // The last month of the open year is in the future, so locking it never blocks other specs.
  const month = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: /^Lock / }) })
    .last();
  const label = await month.getAttribute('aria-label');
  if (label === null) throw new Error('month without a label');
  await month.getByRole('button', { name: `Lock ${label}` }).click();
  const locked = page.getByRole('listitem', { name: label });
  await expect(locked.getByText('Locked', { exact: true })).toBeVisible();
  await expect(page.getByText('Month locked')).toBeVisible();

  await locked.getByRole('button', { name: `Unlock ${label}` }).click();
  await expect(locked.getByRole('button', { name: `Lock ${label}` })).toBeVisible();
});

test('opens the profit and loss and drills into a number', async ({ page }) => {
  await page.goto(`${BASE}/reports/profit-and-loss`);
  await expect(page.getByRole('heading', { level: 1, name: 'Profit and loss' })).toBeVisible();
  await expect(page.getByText('Total income').first()).toBeVisible();
  await expect(page.getByText(/₹[\d,]+/).first()).toBeVisible();

  const drill = page.getByRole('link', { name: /^Open the ledger of / }).first();
  await drill.click();
  await expect(page).toHaveURL(/\/reports\/general-ledger\?.*account=[0-9a-f-]{36}/);
  await expect(page.getByRole('heading', { level: 1, name: 'General ledger' })).toBeVisible();
  await expect(page.getByText('Opening balance').first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Balance' })).toBeVisible();
});

test('exports a report as CSV', async ({ page }) => {
  await page.goto(`${BASE}/reports/trial-balance`);
  await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
  await page.getByRole('button', { name: 'Download' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^trial-balance-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const path = await download.path();
  const content = (await readFile(path, 'utf8')).replace(/^﻿/, '');
  expect(content.split('\r\n')[0]).toBe(
    'Code,Account,Type,Opening debit,Opening credit,Debit,Credit,Closing debit,Closing credit',
  );
});

test('shows the GST returns of last month with the filing checklist', async ({ page }) => {
  await page.goto(`${BASE}/gst`);
  await expect(page.getByRole('heading', { level: 1, name: 'GST' })).toBeVisible();
  await expect(page.getByText(/^(Regular taxpayer|Composition scheme)$/)).toBeVisible();
  await expect(page.getByRole('tab', { name: 'GSTR-1' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Filing checklist' }).click();
  await expect(page).toHaveURL(/tab=checklist/);
  await expect(page.getByText('GSTIN on file')).toBeVisible();
});
