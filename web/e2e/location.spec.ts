import { expect, test } from '@playwright/test';
import { answerSearches } from './places.ts';

test('a customer far from every store finds their place and can shop', async ({ page }) => {
  await answerSearches(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose location' }).first().click();
  await page.getByRole('button', { name: 'Search or choose on the map' }).click();
  const map = page.getByRole('application');
  // The stores.
  await expect(map.getByTestId('map-marker')).toHaveCount(10);

  // A tap on the map works, and does not move it.
  const before = await map.getByTestId('map-marker').first().boundingBox();
  await map.click({ position: { x: 60, y: 20 } });
  await expect(map.getByTestId('map-marker')).toHaveCount(11);
  expect(await map.getByTestId('map-marker').first().boundingBox()).toEqual(before);

  await page.getByLabel('Search for a place').fill('West Patel Nagar');
  await page.getByLabel('Search for a place').press('Enter');
  await page.getByRole('button', { name: /West Patel Nagar/ }).click();
  await page.screenshot({ path: 'test-results/pick.png' });
  await page.getByRole('button', { name: 'Deliver here' }).click();

  // Every store is offered, closest first, on the map and in the list.
  await expect(page.getByTestId('store')).toHaveCount(10);
  await expect(page.getByTestId('store').first()).toContainText('Patel Nagar');
  await expect(map.getByTestId('map-marker')).toHaveCount(11);
  await map.getByRole('button', { name: /^Saket/ }).click();
  await expect(map.getByRole('button', { name: /^Saket/ })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: 'test-results/stores.png' });
  await page.getByRole('button', { name: 'Shop from Saket' }).click();
  await expect(page.getByRole('heading', { name: 'Saket store' })).toBeVisible();
  await expect(page.getByRole('button', { name: /West Patel Nagar/ })).toContainText(/In \d+ (min|h)/);
  await expect(page.getByRole('button', { name: /^Add / }).first()).toBeVisible();
});
