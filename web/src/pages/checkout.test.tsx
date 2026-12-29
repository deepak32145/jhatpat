import { screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useAuth } from '../lib/auth.ts';
import { useCart } from '../lib/cart.ts';
import { useLocation } from '../lib/location.ts';
import { atStore, fillCart, open, signIn } from '../test/app.tsx';
import { HOME, near, order } from '../test/data.ts';
import { callsTo, failOnce, hold, on, refuse } from '../test/server.ts';

const address = () => screen.getByTestId('address').textContent;
const placeButton = () => screen.findByRole('button', { name: /^Place order/ });

it('places one order with cash, even when the first reply is lost', async () => {
  signIn();
  atStore();
  fillCart();
  const { act } = open('/checkout');
  expect(await placeButton()).toBeDisabled();
  expect(screen.getByText('Choose a delivery address first.')).toBeVisible();
  await act.click(screen.getByRole('radio', { name: /Home/ }));
  await act.click(screen.getByRole('radio', { name: /Cash on delivery/ }));
  await waitFor(async () => expect(await placeButton()).toBeEnabled());

  on('POST /commerce/orders', refuse(502, 'The line went dead.'));
  await act.click(await placeButton());
  expect(await screen.findByText('The line went dead.')).toBeVisible();
  on('POST /commerce/orders', order('PLACED'));
  on('GET /commerce/orders/o1', order('PLACED'));
  const placed = hold('POST /commerce/orders');
  await act.click(await placeButton());
  expect(await screen.findByRole('button', { name: 'Placing order…' })).toBeDisabled();
  placed();
  expect(await screen.findByRole('heading', { name: 'Order placed' })).toBeVisible();

  const [first, second] = callsTo('POST /commerce/orders');
  expect(first!.headers['idempotency-key']).toBe(second!.headers['idempotency-key']);
  expect(second!.body).toMatchObject({ paymentMethod: 'COD', expectedTotal: 8500, address: { line1: 'B-12' }, cart: { storeId: 'saket' } });
  expect(second!.body.address).not.toHaveProperty('id');
  expect(useCart.getState().quantities).toEqual({});
});

it('reads the prices again after a conflict, and starts afresh with a used key', async () => {
  signIn();
  atStore();
  fillCart();
  const { act } = open('/checkout');
  await act.click(await screen.findByRole('radio', { name: /Home/ }));
  await waitFor(async () => expect(await placeButton()).toBeEnabled());
  const before = callsTo('POST /commerce/quotes').length;
  on('POST /commerce/orders', refuse(409, 'Prices have changed.', 'PRICE_CHANGED'));
  await act.click(await placeButton());
  await waitFor(() => expect(callsTo('POST /commerce/quotes').length).toBeGreaterThan(before));
  on('POST /commerce/orders', refuse(422, 'Already used.', 'KEY_REUSED'));
  await act.click(await placeButton());
  await screen.findByText('Already used.');
  await act.click(await placeButton());
  await waitFor(() => expect(callsTo('POST /commerce/orders')).toHaveLength(3));
  const keys = callsTo('POST /commerce/orders').map((c) => c.headers['idempotency-key']);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[1]);
});

it('switches the store when the chosen one does not reach the address, and says so', async () => {
  signIn();
  atStore();
  fillCart();
  on('GET /commerce/stores/near', near([{ serves: false }]));
  const { act } = open('/checkout');
  expect(await screen.findByRole('heading', { name: 'From Saket store' })).toBeVisible();
  await act.click(screen.getByRole('radio', { name: /Home/ }));
  expect(await screen.findByText(/Saket does not deliver to this address/)).toBeVisible();
  expect(screen.getByRole('heading', { name: 'From Dwarka store' })).toBeVisible();

  on('GET /commerce/stores/near', near());
  await act.click(screen.getByRole('link', { name: 'Change store' }));
  await act.click(await screen.findByRole('button', { name: 'Shop from Saket' }));
  expect(address()).toBe('/checkout');
  expect(useLocation.getState().store!.id).toBe('saket');
  // The location dialog does not lead away from a checkout.
  await act.click(screen.getByRole('button', { name: /In 8 min/ }));
  await act.click(await screen.findByRole('button', { name: /Dwarka area/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(address()).toBe('/checkout');
});

it('saves a new address, but not where nobody delivers', async () => {
  signIn('CUSTOMER', { addresses: [] });
  atStore();
  fillCart();
  const { act } = open('/checkout');
  await act.type(await screen.findByLabelText('Flat, house or building'), 'C-7');
  await act.type(screen.getByLabelText('Street, sector or area'), 'Saket');
  await act.click(screen.getByRole('radio', { name: 'Work' }));
  on('GET /commerce/stores/nearest', refuse(404, 'We do not deliver there.'));
  await act.click(screen.getByRole('button', { name: 'Save address' }));
  expect(await screen.findByText('We do not deliver there.')).toBeVisible();
  expect(callsTo('POST /identity/me/addresses')).toHaveLength(0);

  on('GET /commerce/stores/nearest', {});
  on('POST /identity/me/addresses', (call) => ({ ...call.body, id: 'a2' }));
  await act.click(screen.getByRole('button', { name: 'Save address' }));
  expect(await screen.findByRole('radio', { name: /Work/ })).toBeChecked();
  expect(useAuth.getState().user!.addresses).toMatchObject([{ id: 'a2', line1: 'C-7', lat: HOME.lat }]);
  await act.click(screen.getByRole('button', { name: 'Add a new address' }));
  await act.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('radio', { name: /Work/ })).toBeVisible();
});

it('does not save an address for someone who was signed out meanwhile', async () => {
  signIn('CUSTOMER', { addresses: [] });
  const { act } = open('/account');
  await act.click(screen.getByRole('button', { name: 'Add address' }));
  await act.type(screen.getByLabelText('Flat, house or building'), 'C-7');
  await act.type(screen.getByLabelText('Street, sector or area'), 'Saket');
  on('POST /identity/me/addresses', () => {
    useAuth.setState({ user: null });
    return HOME;
  });
  await act.click(screen.getByRole('button', { name: 'Save address' }));
  expect(await screen.findByText('Sign in to continue.')).toBeVisible();
});

it('stops at an empty cart and at a cart without prices', async () => {
  signIn();
  atStore();
  const { unmount } = open('/checkout');
  expect(screen.getByText('Your cart is empty.')).toBeVisible();
  unmount();
  fillCart();
  failOnce('POST /commerce/quotes');
  const { act } = open('/checkout');
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(within(await screen.findByRole('main')).getByText('Toned Milk')).toBeVisible();
});
