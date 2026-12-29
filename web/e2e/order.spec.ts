import { execFileSync } from 'node:child_process';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PATEL_NAGAR, SECTOR_45, answerSearches } from './places.ts';

// Runs against docker compose with the settings from .env.example.
const OTP = '123456';
const ADMIN = '9999900001';
const newNumber = () => `9${Math.floor(1e8 + Math.random() * 9e8)}`;

/** Lets the same number ask for a code again at once. */
function resetLoginLimits(digits: string) {
  const keys = [`otp:phone:+91${digits}`, `otp:cooldown:+91${digits}`];
  execFileSync('docker', ['compose', 'exec', '-T', 'redis', 'redis-cli', 'DEL', ...keys], { cwd: '..' });
}

async function openAs(browser: Browser, digits: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.text().includes('Content Security Policy') && problems.push(m.text()));
  page.on('close', () => expect(problems).toEqual([]));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Mobile number').fill(digits);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(/6-digit code/).fill(OTP);
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();
  return page;
}

async function authorization(page: Page) {
  const res = await page.request.post('/api/identity/auth/refresh');
  return { authorization: `Bearer ${(await res.json()).accessToken}` };
}

let admin: Page;
let orderId = '';

test.beforeEach(async ({ browser }) => {
  orderId = '';
  resetLoginLimits(ADMIN);
  admin = await openAs(browser, ADMIN);
});

/** A failed run must not leave an order in someone's queue. */
test.afterEach(async () => {
  if (orderId) {
    const headers = await authorization(admin);
    for (const status of ['CANCELLED', 'DELIVERED']) {
      await admin.request.post(`/api/commerce/admin/orders/${orderId}/status`, { headers, data: { status } });
    }
  }
  await admin.close();
});

/** Its own rider, so that the demo rider's work is left alone. */
async function openRider(browser: Browser): Promise<Page> {
  const digits = newNumber();
  await (await openAs(browser, digits)).close();
  const promoted = await admin.request.put('/api/identity/admin/users/role', {
    headers: await authorization(admin),
    data: { phone: `+91${digits}`, role: 'RIDER' },
  });
  expect(promoted.ok()).toBe(true);
  resetLoginLimits(digits);
  return openAs(browser, digits);
}

const meters = (text: string | null) => (text!.includes('km') ? 1000 : 1) * parseFloat(text!);

test('an order goes from the cart to the door', async ({ browser }) => {
  const [customer, rider] = await Promise.all([openAs(browser, newNumber()), openRider(browser)]);

  await customer.getByRole('button', { name: 'Choose location' }).first().click();
  await customer.getByRole('button', { name: /Sector 45/ }).click();
  await customer.getByRole('button', { name: 'Shop from Sector 45' }).click();
  await customer.getByRole('searchbox').fill('chawal');
  await customer.getByRole('searchbox').press('Enter');
  await customer.getByRole('button', { name: 'Add Basmati Rice' }).click();
  await customer.getByRole('button', { name: 'Add one more Basmati Rice' }).click();
  await customer.getByRole('button', { name: /^Cart/ }).click();
  await customer.getByLabel('Coupon code').fill('welcome50');
  await customer.getByRole('button', { name: 'Apply' }).click();
  // 2 x 142 - 50 + free delivery + 4 handling
  await expect(customer.getByTestId('total')).toHaveText('₹238');
  await customer.getByRole('button', { name: /^Checkout/ }).click();

  // The map starts at the store; the door is a few streets away.
  await customer.getByRole('application').click({ position: { x: 480, y: 60 } });
  await customer.getByLabel('Flat, house or building').fill('B-12');
  await customer.getByLabel('Street, sector or area').fill('Sector 45');
  await customer.getByRole('button', { name: 'Save address' }).click();
  await customer.getByRole('button', { name: /Place order/ }).click();
  await customer.getByRole('button', { name: /^Approve/ }).click();
  const status = customer.getByRole('heading', { level: 1 });
  await expect(status).toHaveText('Order placed');
  orderId = customer.url().split('/').at(-1)!;
  const number = (await customer.getByText(/^Order JP/).textContent())!.replace('Order ', '');
  const code = (await customer.getByTestId('delivery-code').textContent())!;

  await customer.reload();
  await expect(status).toHaveText('Order placed');

  // The new order reaches riders before the store has touched it. All of this must arrive by socket, well before the
  // 15-second poll.
  const riderText = customer.getByTestId('rider-text');
  await expect(riderText).toHaveText('Waiting for a rider to accept');
  await rider.getByRole('link', { name: 'Deliveries' }).click();
  await rider.getByRole('article').filter({ hasText: number }).getByRole('button', { name: 'Accept' }).click();
  await expect(riderText).toHaveText(/has accepted the order/, { timeout: 4000 });
  await rider.getByRole('button', { name: 'I am already at the store' }).click();
  await expect(riderText).toHaveText(/is at the store/, { timeout: 4000 });
  const pickUp = rider.getByRole('button', { name: 'I have picked up the order' });
  await expect(pickUp).toBeDisabled();

  await admin.getByRole('link', { name: 'Active orders' }).click();
  const ticket = admin.getByRole('article').filter({ hasText: number });
  await expect(ticket).toContainText('Sector 45 store');
  await ticket.getByRole('button', { name: 'Start packing' }).click();
  await expect(status).toHaveText('Packing your items', { timeout: 4000 });
  await ticket.getByRole('button', { name: 'Mark packed' }).click();

  await pickUp.click({ timeout: 4000 });
  await expect(status).toHaveText('On the way', { timeout: 4000 });

  // Riding: holding the accelerator moves the scooter on both screens.
  const covered = customer.getByTestId('distance-covered');
  await expect(covered).toHaveText('0 m');
  await rider.getByRole('button', { name: 'Accelerate' }).hover();
  await rider.mouse.down();
  await expect(customer.getByTestId('rider-speed')).toContainText('Riding at', { timeout: 5000 });
  await expect(async () => expect(meters(await covered.textContent())).toBeGreaterThan(20)).toPass({ timeout: 8000 });
  await rider.mouse.up();

  // Braking stops it, on both screens.
  await rider.getByRole('button', { name: 'Brake' }).hover();
  await rider.mouse.down();
  await expect(rider.getByTestId('speed')).toHaveText('0');
  await rider.mouse.up();
  await expect(customer.getByTestId('rider-speed')).toHaveText('Stopped', { timeout: 4000 });
  await customer.screenshot({ path: 'test-results/customer-trip.png', fullPage: true });

  // A reload in the middle of the trip does not send the rider back to the store.
  await rider.reload();
  await rider.getByRole('button', { name: 'Continue trip' }).click();
  await expect(async () =>
    expect(meters(await rider.getByTestId('distance-covered').textContent())).toBeGreaterThan(20),
  ).toPass({ timeout: 3000 });
  await rider.getByRole('button', { name: 'Cruise at 40' }).click();
  await rider.getByRole('button', { name: '10 times faster' }).click();
  await rider.waitForTimeout(1500);
  await rider.screenshot({ path: 'test-results/rider-trip.png' });
  await expect(rider.getByTestId('trip-status')).toHaveText("At the customer's door", { timeout: 45_000 });
  await expect(customer.getByTestId('trip-status')).toHaveText('Your rider is here', { timeout: 5000 });

  await rider.getByLabel(/Customer's delivery code/).fill(code);
  await rider.getByRole('button', { name: 'Complete delivery' }).click();
  await expect(status).toHaveText('Delivered', { timeout: 4000 });
  await expect(rider.getByTestId('earned').first()).toContainText('1 delivery');
  await customer.getByRole('link', { name: 'Orders' }).click();
  await customer.getByLabel('Search your orders').fill('basmati');
  await expect(customer.getByTestId('order')).toContainText('2 × Basmati Rice');
  await customer.getByLabel('Search your orders').fill('milk');
  await expect(customer.getByText('No orders match')).toBeVisible();
  await expect(rider.getByRole('listitem').filter({ hasText: number })).toContainText('₹');

  for (const page of [customer, rider]) await page.close();
});

test('a rider in Gurugram rides to a store in Patel Nagar', async ({ browser }) => {
  const [customer, rider] = await Promise.all([openAs(browser, newNumber()), openRider(browser)]);
  const headers = await authorization(customer);
  const { lat, lng } = PATEL_NAGAR;
  const near = await (await customer.request.get(`/api/commerce/stores/nearest?lat=${lat}&lng=${lng}`)).json();
  const cart = { storeId: near.store.id, items: [{ productId: 'doodhwala-toned-milk', quantity: 1 }] };
  const quote = await (await customer.request.post('/api/commerce/quotes', { data: cart })).json();
  const placed = await customer.request.post('/api/commerce/orders', {
    headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
    data: {
      cart,
      address: { label: 'Home', line1: '12', line2: PATEL_NAGAR.name, landmark: '', lat, lng },
      paymentMethod: 'COD',
      expectedTotal: quote.bill.total,
    },
  });
  expect(placed.status()).toBe(201);
  const order = await placed.json();
  orderId = order.id;
  const adminHeaders = await authorization(admin);
  for (const status of ['PACKING', 'READY']) {
    const moved = await admin.request.post(`/api/commerce/admin/orders/${orderId}/status`, { headers: adminHeaders, data: { status } });
    expect(moved.ok()).toBe(true);
  }
  await customer.goto(`/orders/${orderId}`);

  await answerSearches(rider);
  await rider.getByRole('link', { name: 'Deliveries' }).click();
  await rider.getByRole('article').filter({ hasText: order.number }).getByRole('button', { name: 'Accept' }).click();
  await rider.getByLabel('Search for a place').fill('Sector 45 Gurgaon');
  await rider.getByRole('button', { name: 'Search', exact: true }).click();
  await rider.getByRole('button', { name: new RegExp(SECTOR_45.area) }).click();
  await rider.getByRole('button', { name: 'Start trip from Sector 45' }).click();

  // The customer follows the way to the store.
  await expect(customer.getByTestId('rider-text')).toHaveText(/is on the way to the store/, { timeout: 4000 });
  const left = customer.getByTestId('distance-left');
  await expect(async () => expect(meters(await left.textContent())).toBeGreaterThan(22_000)).toPass({ timeout: 15_000 });
  const total = meters(await left.textContent());
  expect(total).toBeLessThan(60_000);

  await rider.getByRole('button', { name: 'Cruise at 40' }).click();
  await rider.getByRole('button', { name: '10 times faster' }).click();
  await expect(async () => expect(meters(await left.textContent())).toBeLessThan(total - 1000)).toPass({ timeout: 30_000 });
  await expect(customer.getByTestId('fast-time')).toContainText('10× faster');
  await expect(customer.getByTestId('riding-time')).toHaveText(/^\d+ min$/);
  await customer.screenshot({ path: 'test-results/long-trip-customer.png', fullPage: true });
  await rider.screenshot({ path: 'test-results/long-trip-rider.png' });
  await rider.getByRole('button', { name: 'Whole route' }).click();
  await rider.waitForTimeout(1500);
  await rider.screenshot({ path: 'test-results/long-trip-rider-route.png' });

  // A reload carries on along the same route.
  await rider.reload();
  await rider.getByRole('button', { name: 'Continue trip' }).click();
  await expect(async () =>
    expect(meters(await rider.getByTestId('distance-covered').textContent())).toBeGreaterThan(1000),
  ).toPass({ timeout: 3000 });
  for (const page of [customer, rider]) await page.close();
});
