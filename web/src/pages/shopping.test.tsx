import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useAuth } from '../lib/auth.ts';
import { useCart } from '../lib/cart.ts';
import { useLocation } from '../lib/location.ts';
import { atStore, fillCart, open, signIn } from '../test/app.tsx';
import { ITEMS, near, STORES } from '../test/data.ts';
import { calls, callsTo, failOnce, hold, on, refuse } from '../test/server.ts';

const address = () => screen.getByTestId('address').textContent;

function phoneIsAt(position: { latitude: number; longitude: number } | null) {
  vi.stubGlobal('navigator', {
    ...navigator,
    userAgent: navigator.userAgent,
    geolocation: {
      getCurrentPosition: (found: (p: object) => void, failed: () => void) => (position ? found({ coords: position }) : failed()),
    },
  });
}

it('leads a new visitor from the location to a store to the shelves', async () => {
  const { act } = open('/');
  await act.click(screen.getAllByRole('button', { name: /Choose location/ }).at(-1)!);
  await act.click(await screen.findByRole('button', { name: /Dwarka area/ }));
  expect(await screen.findByRole('heading', { name: 'Choose your store' })).toBeVisible();
  expect(await screen.findAllByTestId('store')).toHaveLength(2);
  expect(screen.getByText(/closest to Dwarka area first/)).toBeVisible();
  expect(screen.getByText('39 products in stock')).toBeVisible();

  // A pin on the map selects its store in the list.
  await act.click(await screen.findByRole('button', { name: 'Dwarka, 14.9 km' }));
  expect(screen.getByRole('button', { name: 'Dwarka, 14.9 km' })).toHaveAttribute('aria-pressed', 'true');
  await act.click(screen.getByRole('button', { name: 'Shop from Dwarka' }));
  expect(await screen.findByRole('heading', { name: 'Dwarka store' })).toBeVisible();
  expect(await screen.findByRole('button', { name: 'Add Toned Milk' })).toBeVisible();
  expect(screen.getByText('Sold out')).toBeVisible();
  expect(callsTo('GET /commerce/stores/dwarka/home')).toHaveLength(1);
});

it('shows all stores before a location is known, and asks for one', async () => {
  const { act } = open('/');
  await act.click(screen.getByRole('link', { name: 'See all stores on the map' }));
  expect(await screen.findAllByTestId('store')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /^Shop from/ })).toBeNull();
  await act.click(screen.getByRole('button', { name: 'Set my location' }));
  await act.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('does not offer a store that is too far away, and tries again after a failure', async () => {
  on('GET /commerce/stores/near', near([{}, { serves: false }]));
  failOnce('GET /commerce/stores/near');
  atStore();
  const { act } = open('/stores');
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('button', { name: 'Shop from Dwarka' })).toBeDisabled();
  expect(screen.getByText('too far for this store')).toBeVisible();
  await act.click(screen.getByRole('button', { name: 'Change location' }));
  expect(screen.getByRole('dialog')).toBeVisible();
});

it('finds a place by name or by a tap on the map', async () => {
  on('GET /commerce/stores', STORES.map((s) => ({ ...s, radiusMeters: 5000 })));
  const { act } = open('/');
  await act.click(screen.getAllByRole('button', { name: /Choose location/ })[0]!);
  await screen.findByText('Areas we serve');
  await act.click(screen.getByRole('button', { name: 'Search or choose on the map' }));
  expect(screen.getByText(/inside the green circles/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Deliver here' })).toBeDisabled();

  const box = screen.getByLabelText('Search for a place');
  await act.type(box, '  {Enter}');
  expect(callsTo('GET /commerce/places')).toHaveLength(0);
  on('GET /commerce/places', []);
  await act.type(box, 'nowhere{Enter}');
  expect(await screen.findByText(/Nothing found/)).toBeVisible();
  on('GET /commerce/places', refuse(503, 'Search is not available.'));
  await act.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('Search is not available.')).toBeVisible();
  on('GET /commerce/places', [{ name: 'West Patel Nagar', area: 'Delhi', lat: 28.65, lng: 77.16 }]);
  const found = hold('GET /commerce/places');
  await act.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByRole('button', { name: 'Searching…' })).toBeDisabled();
  found();
  await act.click(await screen.findByRole('button', { name: /West Patel Nagar/ }));
  expect(screen.getByLabelText('Delivery point')).toBeInTheDocument();

  // A tap moves the pin, which then has no name.
  fireEvent.click(await screen.findByRole('application'), { clientX: 100, clientY: 100 });
  await act.click(screen.getByRole('button', { name: 'Deliver here' }));
  await waitFor(() => expect(useLocation.getState().place?.label).toBe('Pinned location'));
  await waitFor(() => expect(address()).toBe('/stores'));
});

it('uses the position of the phone, or explains why not', async () => {
  phoneIsAt(null);
  const { act } = open('/');
  await act.click(screen.getAllByRole('button', { name: /Choose location/ })[0]!);
  await act.click(screen.getByRole('button', { name: 'Use my current location' }));
  expect(await screen.findByText(/could not read your location/)).toBeVisible();
  phoneIsAt({ latitude: 28.5, longitude: 77.2 });
  let answer!: () => void;
  const read = navigator.geolocation.getCurrentPosition;
  navigator.geolocation.getCurrentPosition = (found) => void (answer = () => read(found));
  await act.click(screen.getByRole('button', { name: 'Use my current location' }));
  expect(await screen.findByRole('button', { name: 'Finding you…' })).toBeDisabled();
  answer();
  await waitFor(() => expect(useLocation.getState().place).toEqual({ label: 'Current location', lat: 28.5, lng: 77.2 }));
});

it('says so when nobody delivers to a place, and changes nothing', async () => {
  signIn();
  on('GET /commerce/stores/near', near([{ serves: false }, { serves: false }]));
  const { act } = open('/');
  await act.click(screen.getAllByRole('button', { name: /Choose location/ })[0]!);
  await act.click(await screen.findByRole('button', { name: /B-12/ }));
  expect(await screen.findByText('We do not deliver to this location yet.')).toBeVisible();
  expect(useLocation.getState().place).toBeNull();
});

it('searches, browses and pages through products', async () => {
  atStore();
  on('GET /commerce/stores/:id/products', (call) => ({
    items: call.query.get('page') === '0' ? ITEMS.slice(0, 1) : ITEMS.slice(1),
    hasMore: call.query.get('page') === '0',
  }));
  const { act } = open('/');
  const box = screen.getByRole('searchbox', { name: 'Search products' });
  await act.type(box, ' {Enter}');
  expect(address()).toBe('/');
  await act.type(box, 'milk{Enter}');
  expect(await screen.findByRole('heading', { name: 'Results for “milk”' })).toBeVisible();
  const more = hold('GET /commerce/stores/saket/products');
  await act.click(await screen.findByRole('button', { name: 'Show more' }));
  expect(await screen.findByRole('button', { name: 'Loading…' })).toBeDisabled();
  more();
  expect(await screen.findByText('Salted Butter')).toBeVisible();
  expect(screen.getByText('20% off')).toBeVisible();

  on('GET /commerce/stores/:id/products', { items: [], hasMore: false });
  await act.click(screen.getByRole('link', { name: /Fruits/ }));
  expect(await screen.findByText(/Nothing matches here/)).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Fruits' })).toBeVisible();
  expect(calls.at(-1)!.query.get('category')).toBe('fruits');
});

it('shows a product with what is left of it', async () => {
  atStore();
  failOnce('GET /commerce/stores/:id/products/butter');
  const { act } = open('/product/butter');
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Salted Butter' })).toBeVisible();
  expect(screen.getByText('Only 3 left')).toBeVisible();
  await act.click(screen.getByRole('button', { name: 'Add Salted Butter' }));
  const more = screen.getByRole('button', { name: 'Add one more Salted Butter' });
  await act.click(more);
  await act.click(more);
  expect(more).toBeDisabled();
  await act.click(screen.getByRole('button', { name: 'Remove one Salted Butter' }));
  expect(useCart.getState().quantities).toEqual({ butter: 2 });
  const less = screen.getByRole('button', { name: 'Remove one Salted Butter' });
  await act.click(less);
  await act.click(less);
  expect(useCart.getState().quantities).toEqual({});
  await act.click(screen.getByRole('link', { name: 'Doodhwala' }));
  expect(address()).toBe('/search?q=Doodhwala');
});

it('goes home from shelves that have no store', () => {
  open('/product/milk');
  expect(address()).toBe('/');
});
it('goes home from a search without a store', () => {
  open('/search?q=milk');
  expect(address()).toBe('/');
});

it.each([
  ['/', 'GET /commerce/stores/:id/home'],
  ['/search?q=milk', 'GET /commerce/stores/:id/products'],
])('offers to try again when %s fails', async (path, route) => {
  atStore();
  failOnce(route.replace(':id', 'saket'), 'The shelves fell over.');
  const { act } = open(path);
  expect(await screen.findByText('The shelves fell over.')).toBeVisible();
  await act.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Toned Milk')).toBeVisible();
});

it('keeps the cart, applies coupons and deals with missing stock', async () => {
  atStore();
  signIn();
  const { act } = open('/');
  await act.click(await screen.findByRole('button', { name: /^Cart/ }));
  const cart = screen.getByRole('dialog', { name: 'Your cart' });
  await act.click(within(cart).getByRole('button', { name: 'Start shopping' }));
  await act.click(await screen.findByRole('button', { name: 'Add Toned Milk' }));
  await act.click(screen.getByRole('button', { name: /^Cart/ }));
  expect(await screen.findByText('Add ₹171 more for free delivery.')).toBeVisible();
  expect(screen.getByTestId('total')).toHaveTextContent('₹57');

  const code = screen.getByLabelText('Coupon code');
  await act.type(code, 'nope');
  await act.click(screen.getByRole('button', { name: 'Apply' }));
  expect(await screen.findByText('This coupon does not exist.')).toBeVisible();
  await act.click(screen.getByRole('button', { name: 'Remove' }));
  await act.type(code, 'welcome50{Enter}');
  expect(await screen.findByText('Coupon applied.')).toBeVisible();
  expect(screen.getByText('−₹50')).toBeVisible();

  on('POST /commerce/quotes', (call) => {
    const wanted = call.body.items[0].quantity;
    return {
      ...JSON.parse(JSON.stringify(fullQuote())),
      shortages: wanted > 1 ? [{ productId: 'milk', available: 1 }] : [],
    };
  });
  await act.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add one more Toned Milk' }));
  await act.click(await screen.findByRole('button', { name: 'Continue with what is available' }));
  await waitFor(() => expect(screen.getByRole('button', { name: /^Checkout/ })).toBeEnabled());
  await act.click(screen.getByRole('button', { name: /^Checkout/ }));
  expect(address()).toBe('/checkout');
});

const fullQuote = () => ({
  lines: [{ productId: 'milk', name: 'Toned Milk', unit: '500 ml', emoji: '🥛', imageUrl: null, price: 2800, mrp: 2800, quantity: 1 }],
  shortages: [],
  bill: { mrpTotal: 22_800, itemsTotal: 22_800, discount: 0, deliveryFee: 0, handlingFee: 400, total: 23_200 },
  couponCode: 'WELCOME50', couponMessage: 'Coupon applied.', freeDeliveryFrom: 19_900,
});

it('reports a cart that cannot be priced', async () => {
  atStore();
  fillCart({ milk: 1, butter: 1 });
  on('POST /commerce/quotes', refuse(500, 'No prices today.'));
  const { act } = open('/');
  await act.click(screen.getByRole('button', { name: /^Cart/ }));
  expect(await screen.findByText('No prices today.')).toBeVisible();
  on('POST /commerce/quotes', () => ({
    ...fullQuote(),
    shortages: [{ productId: 'milk', available: 0 }, { productId: 'butter', available: 0 }],
  }));
  await act.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/2 items are not available/)).toBeVisible();
});

it('signs in with a code before checking out', async () => {
  atStore();
  fillCart();
  const { act } = open('/');
  await act.click(screen.getByRole('button', { name: /^Cart/ }));
  await act.click(await screen.findByRole('button', { name: 'Sign in to check out' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sign in' });
  on('POST /identity/auth/otp', refuse(429, 'Wait a little.'));
  await act.type(within(dialog).getByLabelText(/Mobile number/), '98765-43210');
  await act.click(screen.getByRole('button', { name: 'Send code' }));
  expect(await screen.findByText('Wait a little.')).toBeVisible();
  on('POST /identity/auth/otp', { resendInSeconds: 1 });
  const sent = hold('POST /identity/auth/otp');
  await act.click(screen.getByRole('button', { name: 'Send code' }));
  expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled();
  sent();
  expect(callsTo('POST /identity/auth/otp').at(-1)!.body).toEqual({ phone: '+919876543210' });

  expect(await screen.findByRole('button', { name: 'Resend in 1s' })).toBeDisabled();
  await act.click(await screen.findByRole('button', { name: 'Resend code' }, { timeout: 3000 }));
  await act.click(await screen.findByRole('button', { name: 'Change number' }));
  await act.click(await screen.findByRole('button', { name: 'Send code' }));
  on('POST /identity/auth/verify', refuse(401, 'That code is wrong.'));
  await act.type(await screen.findByLabelText(/6-digit code/), '111111');
  const signInButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' });
  await act.click(signInButton());
  expect(await screen.findByText('That code is wrong.')).toBeVisible();
  on('POST /identity/auth/verify', () => ({ accessToken: 't', user: { id: 'u', role: 'CUSTOMER', name: 'Asha', addresses: [], phone: '' } }));
  const checked = hold('POST /identity/auth/verify');
  await act.click(signInButton());
  expect(await screen.findByRole('button', { name: 'Checking…' })).toBeDisabled();
  checked();
  await waitFor(() => expect(useAuth.getState().status).toBe('in'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('closes a dialog with Escape or a click beside it', async () => {
  const { act } = open('/');
  await act.click(screen.getByRole('button', { name: 'Sign in' }));
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await act.click(screen.getByRole('button', { name: 'Sign in' }));
  fireEvent.click(screen.getByLabelText(/Mobile number/));
  fireEvent.click(screen.getByRole('dialog'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
