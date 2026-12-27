import { execFileSync } from 'node:child_process';
import { expect, test, type Browser, type Page } from '@playwright/test';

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

  // Updates must reach the customer by socket, well before the 15-second poll.
  await admin.getByRole('link', { name: 'Active orders' }).click();
  const ticket = admin.getByRole('article').filter({ hasText: number });
  await expect(ticket).toContainText('Sector 45 store');
  await ticket.getByRole('button', { name: 'Start packing' }).click();
  await expect(status).toHaveText('Packing your items', { timeout: 4000 });
  await ticket.getByRole('button', { name: 'Mark packed' }).click();

  await rider.getByRole('link', { name: 'Deliveries' }).click();
  await rider.getByRole('article').filter({ hasText: number }).getByRole('button', { name: 'Accept' }).click();
  await expect(status).toHaveText('On the way', { timeout: 4000 });
  await expect(customer.getByText('about to set off')).toBeVisible();

  // Riding: holding the accelerator moves the scooter on both screens.
  await rider.getByRole('button', { name: 'Start trip' }).click();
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

  for (const page of [customer, rider]) await page.close();
});
