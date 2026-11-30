import { test, expect } from '@playwright/test';
import { clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright';

test.beforeAll(async () => {
  await clerkSetup();
});

test('journal commits survive reopening and failed saves do not complete or advance a day', async ({ page }) => {
  test.setTimeout(180_000);
  await setupClerkTestingToken({ page });
  await page.goto('/sign-up');
  const unique = Date.now();
  await page.getByPlaceholder('Email address').fill(`nourish-save-${unique}+clerk_test@example.com`);
  await page.getByPlaceholder('Create password').fill(`NourishSaveCheck!${unique}`);
  await page.getByText('Continue', { exact: true }).click();
  await expect(page.getByPlaceholder('Verification code')).toBeVisible({ timeout: 45_000 });
  await page.getByPlaceholder('Verification code').fill('424242');
  await page.getByText('Verify email', { exact: true }).click();
  await expect(page).not.toHaveURL(/sign-up/, { timeout: 45_000 });

  await page.goto('/journey');
  const dayOne = page.getByRole('button', { name: 'Day 1: Finding your baseline', exact: true });
  await expect(dayOne).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Day 1 energy: bright', exact: true }).click();
  await expect(page.getByTestId('journey-saved-1')).toBeVisible();
  await page.getByRole('button', { name: 'Day 1: Mark complete', exact: true }).click();
  await expect(page.getByTestId('journey-saved-1')).toBeVisible();
  await expect(dayOne).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Day 1: Mark incomplete', exact: true })).toBeVisible();
  await test.info().attach('journal-confirmed-save', { body: await page.screenshot(), contentType: 'image/png' });

  await page.reload();
  await expect(page.getByRole('button', { name: 'Day 2: Gentle hydration', exact: true }))
    .toHaveAttribute('aria-expanded', 'true');
  await dayOne.click();
  await expect(page.getByRole('button', { name: 'Day 1 energy: bright', exact: true }))
    .toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Day 1: Mark incomplete', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Day 2: Gentle hydration', exact: true }).click();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    const browser = window as unknown as { restoreJourneyTestStorage?: () => void };
    browser.restoreJourneyTestStorage = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('nourish_journey_state:')) throw new Error('Simulated storage failure');
      return original.call(this, key, value);
    };
  });
  await page.getByRole('button', { name: 'Day 2: Mark complete', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This check-in was not saved');
  await expect(page.getByRole('button', { name: 'Day 2: Mark complete', exact: true })).toBeVisible();
  await expect(page.getByTestId('journey-saved-2')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Day 2: Gentle hydration', exact: true }))
    .toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => {
    (window as unknown as { restoreJourneyTestStorage?: () => void }).restoreJourneyTestStorage?.();
  });
  await page.getByRole('button', { name: 'Day 2 energy: steady', exact: true }).click();
  await expect(page.getByTestId('journey-saved-2')).toBeVisible();
  await page.getByRole('button', { name: 'Day 2: Mark complete', exact: true }).click();
  await expect(page.getByTestId('journey-saved-2')).toBeVisible();
  await page.goto('/');
  await page.goto('/journey');
  await expect(page.getByRole('button', { name: 'Day 3: Honoring fatigue', exact: true }))
    .toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Day 2: Gentle hydration', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Day 2 energy: steady', exact: true }))
    .toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Day 2: Mark incomplete', exact: true })).toBeVisible();
  await test.info().attach('journal-reopened-after-retry', { body: await page.screenshot(), contentType: 'image/png' });

  // This is a Test Store cancellation check, not a native Google Play purchase.
  await page.goto('/paywall');
  await expect(page.getByTestId('purchase-premium-monthly')).toBeEnabled({ timeout: 25_000 });
  await page.getByTestId('purchase-premium-monthly').click();
  await expect(page.getByTestId('confirm-test-purchase')).toBeVisible();
  await page.getByTestId('cancel-test-purchase').click();
  await expect(page.getByTestId('confirm-test-purchase')).not.toBeVisible();
  await expect(page.getByText('Your Nourish access is ready.', { exact: true })).toHaveCount(0);
});
