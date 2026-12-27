import { expect, test } from '@playwright/test';

test('a customer chooses a location on the map', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose location' }).first().click();
  await page.getByRole('button', { name: 'Choose on the map' }).click();
  const map = page.getByRole('application');
  const deliver = page.getByRole('button', { name: 'Deliver here' });
  await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(3);
  await page.screenshot({ path: 'test-results/pick.png' });

  await map.click({ position: { x: 60, y: 20 } });
  await deliver.click();
  await expect(page.getByRole('alert')).toContainText('We do not deliver');

  // The middle of the first circle.
  const circle = (await page.locator('.leaflet-overlay-pane path').first().boundingBox())!;
  await page.mouse.click(circle.x + circle.width / 2, circle.y + circle.height / 2);
  await deliver.click();
  await expect(page.getByRole('button', { name: /Pinned location/ })).toBeVisible();
});
