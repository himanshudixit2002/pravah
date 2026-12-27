import { expect, test } from '@playwright/test';

/**
 * Auth and onboarding journeys (item 19) against `next start` and the local Supabase stack.
 *
 * Fixture dependencies:
 * - Local Supabase running with e-mail confirmations off (`supabase/config.toml`
 *   `[auth.email] enable_confirmations = false`), so a password sign-up opens a session at once.
 * - An SMS provider enabled in `supabase/config.toml` (HANDOFF section 9) so the fixed test codes
 *   of `[auth.sms.test_otp]` work; without one the phone tab says phone sign-in is unavailable.
 * - The demo seed (item 18, `pnpm db:seed`) for the customer account `+919876543210` with OTP
 *   `123456` (`supabase/seed/README.md`). Supabase would create the account on first sign-in
 *   otherwise, but the journey is meant to sign the seeded customer in.
 *
 * The sign-up journey creates its own user and business (timestamped), so it can run repeatedly
 * and in parallel with other specs.
 */

/** Server Actions that sign in or create a business make several auth and database round trips. */
const ACTION = { timeout: 20_000 };

test('signs up with email and password, finishes the required onboarding steps and lands on the dashboard', async ({
  page,
}) => {
  const stamp = Date.now();
  const slug = `e2e-chai-${stamp}`;

  await page.goto('/sign-up');
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Your name').fill('E2E Owner');
  await page.getByLabel('Email', { exact: true }).fill(`owner.${stamp}@example.com`);
  // The "Password" tab labels its panel too, so the field is found by its purpose.
  await page.locator('input[autocomplete="new-password"]').fill('chai-and-biscuits');
  await page.getByRole('checkbox', { name: /I agree to the Terms of Service/ }).click();
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL(/\/onboarding/, ACTION);
  await expect(page.getByRole('heading', { level: 2, name: 'Choose a plan' })).toBeVisible();
  await page.getByRole('radio', { name: /^Starter/ }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { level: 2, name: 'Business type' })).toBeVisible();
  await page.getByRole('radio', { name: /Food and beverage/ }).click();
  await page.getByRole('checkbox', { name: 'Café' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { level: 2, name: 'Business profile' })).toBeVisible();
  await page.getByLabel('Business name').fill(`E2E Chai ${stamp}`);
  await expect(page.getByLabel('Your page address')).toHaveValue(slug);
  await expect(page.getByText('Available', { exact: true })).toBeVisible(ACTION);
  await page.getByRole('button', { name: 'Create my business' }).click();

  await expect(page).toHaveURL(new RegExp(`org=${slug}&step=branding`), ACTION);
  const progress = page.getByRole('navigation', { name: 'Setup progress' });
  await progress.getByRole('button', { name: /Address and map pin/ }).click();

  await expect(page.getByRole('heading', { level: 2, name: 'Address and map pin' })).toBeVisible();
  await page.getByLabel('Address line 1').fill('Shop 4, FC Road');
  await page.getByLabel('City').fill('Pune');
  await page.getByLabel('PIN code').fill('411004');
  await page.getByLabel('State or union territory').click();
  await page.getByRole('option', { name: 'Maharashtra' }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();

  await expect(page).toHaveURL(new RegExp(`org=${slug}&step=opening_hours`), ACTION);
  await progress.getByRole('button', { name: /All set/ }).click();
  await page.getByRole('link', { name: 'Go to dashboard' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/${slug}$`), ACTION);
});

test('signs in with the seeded test phone number and its fixed code', async ({ page }) => {
  await page.goto('/sign-in?method=phone');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill('9876543210');
  await page.getByRole('button', { name: 'Send code' }).click();

  await expect(page).toHaveURL(/\/verify$/, ACTION);
  await expect(page.getByText(/We sent a 6-digit code to \+91 98XXX XX210/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Digit 1 of 6' }).click();
  await page.keyboard.type('123456');

  await expect(page).toHaveURL(/\/account/, ACTION);
});

test('rejects a wrong password without leaving the sign-in page', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email', { exact: true }).fill('nobody@example.com');
  await page.locator('input[autocomplete="current-password"]').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Next.js's route announcer is an alert too, so the message is found by its text.
  await expect(page.getByText('The email, phone or password is incorrect.')).toBeVisible(ACTION);
  await expect(page).toHaveURL(/\/sign-in/);
});
