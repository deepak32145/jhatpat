import type { Page } from '@playwright/test';

export const PATEL_NAGAR = { name: 'West Patel Nagar', area: 'Patel Nagar, Delhi', lat: 28.6519, lng: 77.1629 };
export const SECTOR_45 = { name: 'Sector 45', area: 'Gurgaon, Haryana', lat: 28.4449, lng: 77.0664 };

/** The real search is a public service, which tests should neither load nor depend on. */
export const answerSearches = (page: Page) =>
  page.route('**/api/commerce/places?*', (route) =>
    route.fulfill({ json: route.request().url().includes('Patel') ? [PATEL_NAGAR] : [SECTOR_45] }),
  );
