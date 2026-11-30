import { expect, test } from '@playwright/test';

test('opens the approved Nourish paywall and confirms a matching purchase safely in test mode', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-paywall').click();

  await expect(page.locator('[data-testid^="paywall-tier-"]')).toHaveCount(3);
  await expect(page.getByTestId('paywall-tier-free')).toHaveCount(0);
  await expect(page.getByTestId('paywall-tier-premium-monthly')).toBeVisible();
  await expect(page.getByTestId('paywall-tier-premium-annual')).toBeVisible();
  await expect(page.getByTestId('paywall-tier-founder-diamond')).toBeVisible();
  await expect(page.getByTestId('paywall-tier-premium-monthly')).toContainText('14-day free trial');
  await expect(page.getByTestId('paywall-tier-premium-annual')).toContainText('14-day free trial');
  await expect(page.getByTestId('paywall-tier-founder-diamond')).toContainText('14-day free trial');
  await expect(page.getByTestId('restore-purchases')).toBeVisible();

  const monthlyPurchase = page.getByTestId('purchase-premium-monthly');
  await expect(monthlyPurchase).toBeEnabled();
  await monthlyPurchase.click();
  await expect(page.getByText('Test this purchase?')).toBeVisible();
  await expect(page.getByTestId('confirm-test-purchase')).toBeVisible();
  await page.getByTestId('cancel-test-purchase').click();
  await expect(page.getByText('Test this purchase?')).toHaveCount(0);
});

test('blocks a free deep link to member-only recipe content', async ({ page }) => {
  await page.goto('/meal/comforting-lentil-soup');

  await expect(page.getByTestId('locked-meal-paywall')).toBeVisible();
  await expect(page.getByText('This recipe is in the Nourish library.')).toBeVisible();
  await expect(page.locator('[data-testid^="ingredient-row-"]')).toHaveCount(0);
});