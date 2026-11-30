import { expect, test, type Page } from '@playwright/test';

async function unlockPremium(page: Page) {
  await page.getByTestId('open-paywall').click();
  const monthlyPurchase = page.getByTestId('purchase-premium-monthly');
  if (await monthlyPurchase.isDisabled()) return false;
  await monthlyPurchase.click();
  await page.getByTestId('confirm-test-purchase').click();
  await page.getByRole('button', { name: 'Test valid purchase' }).click();
  await expect(page.getByText('Your Nourish access is ready.')).toBeVisible();
  await page.getByTestId('close-paywall').click();
  return true;
}

test('saves, reloads, and restores a customized meal plan', async ({ page }) => {
  const planName = `Regression plan ${Date.now()}`;

  await page.goto('/');
  test.skip(!(await unlockPremium(page)), 'A matching Premium Monthly Test Store package is unavailable.');
  await page.getByTestId('meal-card-golden-salmon-bowl').click();
  await expect(page.getByTestId('save-plan')).toBeVisible();

  await page.getByTestId('increase-salmon').click();
  await page.getByTestId('remove-turmeric').click();
  await page.getByTestId('add-ingredient').click();
  await page.getByTestId('ingredient-name-input').fill('Toasted pumpkin seeds');
  await page.getByTestId('ingredient-amount-input').fill('0.5');
  await page.getByTestId('ingredient-unit-input').fill('tbsp');
  await page.getByTestId('confirm-add-ingredient').click();

  await expect(page.getByTestId('ingredient-row-salmon')).toContainText('2.25 pieces');
  await expect(page.getByTestId('ingredient-row-turmeric')).toHaveCount(0);
  await expect(page.getByTestId(/ingredient-row-custom-/)).toContainText('0.5 tbsp');

  await page.getByTestId('save-plan').click();
  await page.getByTestId('plan-name-input').fill(planName);
  await page.getByTestId('confirm-save-plan').click();

  const savedPlan = page.getByRole('button', { name: `Open saved plan ${planName}` });
  await expect(savedPlan).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: `Open saved plan ${planName}` })).toBeVisible();

  await page.getByRole('button', { name: `Open saved plan ${planName}` }).click();
  await expect(page.getByText(`Saved as “${planName}”`)).toBeVisible();
  await expect(page.getByTestId('ingredient-row-salmon')).toContainText('2.25 pieces');
  await expect(page.getByTestId('ingredient-row-quinoa')).toContainText('1 cup');
  await expect(page.getByTestId('ingredient-row-broccoli')).toContainText('2 cups');
  await expect(page.getByTestId('ingredient-row-lemon')).toContainText('1 whole');
  await expect(page.getByTestId('ingredient-row-turmeric')).toHaveCount(0);
  await expect(page.getByTestId(/ingredient-row-custom-/)).toContainText('Toasted pumpkin seeds');
  await expect(page.getByTestId(/ingredient-row-custom-/)).toContainText('0.5 tbsp');
  await expect(page.locator('[data-testid^="ingredient-row-"]')).toHaveCount(5);
});

test('keeps two rapid customized saves as separate plans', async ({ page }) => {
  const timestamp = Date.now();
  const firstPlanName = `Rapid salmon plan ${timestamp}`;
  const secondPlanName = `Rapid quinoa-free plan ${timestamp}`;

  await page.goto('/');
  test.skip(!(await unlockPremium(page)), 'A matching Premium Monthly Test Store package is unavailable.');
  await page.getByTestId('meal-card-golden-salmon-bowl').click();
  await expect(page.getByTestId('save-plan')).toBeVisible();

  await page.getByTestId('increase-salmon').click();
  await page.getByTestId('remove-turmeric').click();
  await page.getByTestId('save-plan').click();
  await page.getByTestId('plan-name-input').fill(firstPlanName);
  await page.getByTestId('confirm-save-plan').click();

  await page.goto('/');
  await page.getByTestId('meal-card-golden-salmon-bowl').click();
  await expect(page.getByTestId('save-plan')).toBeVisible();

  await page.getByTestId('remove-quinoa').click();
  await page.getByTestId('save-plan').click();
  await page.getByTestId('plan-name-input').fill(secondPlanName);
  await page.getByTestId('confirm-save-plan').click();

  await page.reload();
  const firstSavedPlan = page.getByRole('button', { name: `Open saved plan ${firstPlanName}` });
  const secondSavedPlan = page.getByRole('button', { name: `Open saved plan ${secondPlanName}` });
  await expect(firstSavedPlan).toBeVisible();
  await expect(secondSavedPlan).toBeVisible();

  await firstSavedPlan.click();
  await expect(page.getByText(`Saved as “${firstPlanName}”`)).toBeVisible();
  await expect(page.getByTestId('ingredient-row-salmon')).toContainText('2.25 pieces');
  await expect(page.getByTestId('ingredient-row-quinoa')).toContainText('1 cup');
  await expect(page.getByTestId('ingredient-row-turmeric')).toHaveCount(0);

  await page.getByTestId('meal-detail-back').click();
  await expect(secondSavedPlan).toBeVisible();
  await secondSavedPlan.click();
  await expect(page.getByText(`Saved as “${secondPlanName}”`)).toBeVisible();
  await expect(page.getByTestId('ingredient-row-salmon')).toContainText('2 pieces');
  await expect(page.getByTestId('ingredient-row-quinoa')).toHaveCount(0);
  await expect(page.getByTestId('ingredient-row-turmeric')).toContainText('1 tsp');
});

test('updates a saved plan without creating a duplicate', async ({ page }) => {
  const timestamp = Date.now();
  const initialPlanName = `Editable salmon plan ${timestamp}`;
  const updatedPlanName = `Updated salmon plan ${timestamp}`;

  await page.goto('/');
  test.skip(!(await unlockPremium(page)), 'A matching Premium Monthly Test Store package is unavailable.');
  await page.getByTestId('meal-card-golden-salmon-bowl').click();
  await expect(page.getByTestId('save-plan')).toBeVisible();
  await page.getByTestId('increase-salmon').click();
  await page.getByTestId('save-plan').click();
  await page.getByTestId('plan-name-input').fill(initialPlanName);
  await page.getByTestId('confirm-save-plan').click();

  await page.getByRole('button', { name: `Open saved plan ${initialPlanName}` }).click();
  await expect(page.getByRole('button', { name: 'Update saved plan' })).toContainText('Update saved plan');
  await page.getByTestId('increase-salmon').last().click();
  await page.getByRole('button', { name: 'Update saved plan' }).click();
  await page.getByTestId('plan-name-input').fill(updatedPlanName);
  await page.getByTestId('confirm-save-plan').click();

  await expect(page.getByRole('button', { name: `Open saved plan ${updatedPlanName}` })).toBeVisible();
  await expect(page.getByRole('button', { name: `Open saved plan ${initialPlanName}` })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('button', { name: `Open saved plan ${updatedPlanName}` })).toBeVisible();
  await page.getByRole('button', { name: `Open saved plan ${updatedPlanName}` }).click();
  await expect(page.getByText(`Saved as “${updatedPlanName}”`)).toBeVisible();
  await expect(page.getByTestId('ingredient-row-salmon')).toContainText('2.5 pieces');
});

test('keeps a saved plan after cancelling deletion and removes it after relaunch', async ({ page, context }) => {
  const planName = `Delete confirmation plan ${Date.now()}`;

  await page.goto('/');
  test.skip(!(await unlockPremium(page)), 'A matching Premium Monthly Test Store package is unavailable.');
  await page.getByTestId('meal-card-golden-salmon-bowl').click();
  await expect(page.getByTestId('save-plan')).toBeVisible();
  await page.getByTestId('save-plan').click();
  await page.getByTestId('plan-name-input').fill(planName);
  await page.getByTestId('confirm-save-plan').click();

  const savedPlan = page.getByRole('button', { name: `Open saved plan ${planName}` });
  await expect(savedPlan).toBeVisible();

  const deleteButton = page.getByRole('button', { name: `Delete ${planName}` });
  await deleteButton.click();
  await expect(page.getByTestId('delete-plan-dialog')).toContainText('Delete saved plan?');
  await expect(page.getByTestId('delete-plan-dialog')).toContainText(planName);
  await expect(savedPlan).toBeVisible();

  await page.getByTestId('cancel-delete-plan').click();
  await expect(page.getByTestId('delete-plan-dialog')).toHaveCount(0);
  await expect(savedPlan).toBeVisible();

  await deleteButton.click();
  await expect(page.getByTestId('delete-plan-dialog')).toContainText(planName);
  await page.getByTestId('confirm-delete-plan').click();
  await expect(page.getByRole('button', { name: `Open saved plan ${planName}` })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('button', { name: `Open saved plan ${planName}` })).toHaveCount(0);

  // A fresh page in the same device context verifies AsyncStorage persistence
  // across an app relaunch rather than only a React route refresh.
  await page.close();
  const relaunchedPage = await context.newPage();
  await relaunchedPage.goto('/');
  await expect(relaunchedPage.getByRole('button', { name: `Open saved plan ${planName}` })).toHaveCount(0);
  await relaunchedPage.close();
});