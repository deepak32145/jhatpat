import { screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Order } from '../lib/types.ts';
import { open, signIn } from '../test/app.tsx';
import { order, ROUTE, withRider } from '../test/data.ts';
import { callsTo, failOnce, hold, on, refuse } from '../test/server.ts';
import { FakeSocket } from '../test/socket.ts';

/** Shows an order whose state the test can change, as the server would announce it. */
function show(first: Order, state?: unknown) {
  signIn();
  let now = first;
  on('GET /commerce/orders/o1', () => now);
  on('GET /commerce/orders/o1/route', ROUTE);
  const view = open('/orders/o1', state);
  return {
    ...view,
    set: (next: Order) => (now = next),
    async change(next: Order) {
      now = next;
      await FakeSocket.last.fire('order:updated');
    },
  };
}
const move = (leg: 'PICKUP' | 'DELIVERY', covered: number, more: object = {}) =>
  FakeSocket.last.fire('rider:location', { orderId: 'o1', location: { leg, lat: 28.52, lng: 77.21, at: Date.now(), covered, ...more } });

it('follows an order from the shop to the door', async () => {
  const { change } = show(order('PLACED'));
  expect(await screen.findByRole('heading', { name: 'Order placed' })).toBeVisible();
  expect(screen.getByText('Waiting for a rider to accept')).toBeVisible();
  expect(screen.getByText(/^Expected by/)).toBeVisible();
  expect(screen.getByTestId('delivery-code')).toHaveTextContent('1234');

  await change(order('PLACED', withRider()));
  expect(await screen.findByText('Ravi has accepted the order')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:+919999900002');
  expect(screen.queryByText(/^Expected by/)).toBeNull();

  const startedAt = '2026-12-28T10:02:30.000Z';
  await change(order('PACKING', withRider({ startedAt })));
  expect(await screen.findByText('Ravi is on the way to the store')).toBeVisible();
  expect(callsTo('GET /commerce/orders/o1/route')[0]!.query.get('leg')).toBe('PICKUP');
  await move('PICKUP', 200, { speed: 32, elapsed: 90, pace: 10 });
  expect(await screen.findByText(/min from the store$/)).toBeVisible();
  expect(screen.getByTestId('rider-speed')).toHaveTextContent('Riding at 32 km/h');
  expect(screen.getByTestId('fast-time')).toHaveTextContent('10× faster');
  expect(screen.getByTestId('riding-time')).toHaveTextContent('1 min');
  // It glides from one position to the next.
  await move('PICKUP', 600, { speed: 0 });
  await waitFor(() => expect(screen.getByTestId('distance-covered')).toHaveTextContent('600 m'), { timeout: 3000 });
  expect(screen.getByTestId('rider-speed')).toHaveTextContent('Stopped');

  await change(order('READY', withRider({ startedAt, arrivedAt: startedAt })));
  expect(await screen.findByText('Ravi is at the store')).toBeVisible();

  await change(order('OUT_FOR_DELIVERY', withRider({ startedAt, arrivedAt: startedAt })));
  expect(await screen.findByRole('heading', { name: 'On the way' })).toBeVisible();
  expect(screen.getByText(/about to set off/)).toBeVisible();
  // A late position from the way to the store does not count.
  await move('PICKUP', 1100);
  expect(screen.getByText(/about to set off/)).toBeVisible();
  await move('DELIVERY', 0);
  await waitFor(() => expect(screen.getByTestId('distance-covered')).toHaveTextContent('0 m'));
  await move('DELIVERY', 1111);
  expect(await screen.findByText('Your rider is here', {}, { timeout: 3000 })).toBeVisible();

  await change(order('DELIVERED', withRider({ startedAt, arrivedAt: startedAt })));
  expect(await screen.findByRole('heading', { name: 'Delivered' })).toBeVisible();
  expect(screen.queryByRole('application')).toBeNull();
}, 15_000);

it('shows the last known position after a reload, and ignores other orders', async () => {
  signIn();
  on('GET /commerce/orders/o1', order('OUT_FOR_DELIVERY', { ...withRider(), rider: { name: '', phone: '+91' } }));
  on('GET /commerce/orders/o1/route', ROUTE);
  open('/orders/o1');
  FakeSocket.last.lastLocation = { leg: 'DELIVERY', lat: 28.52, lng: 77.21, covered: 300, at: 5 };
  await screen.findByText(/about to set off/);
  await FakeSocket.last.fire('connect');
  await waitFor(() => expect(screen.getByTestId('distance-covered')).toHaveTextContent('300 m'));
  await FakeSocket.last.fire('rider:location', { orderId: 'other', location: { leg: 'DELIVERY', covered: 900, at: 9 } });
  await move('DELIVERY', 500);
  // An older answer does not take the rider back.
  await FakeSocket.last.fire('connect');
  await waitFor(() => expect(screen.getByTestId('distance-covered')).toHaveTextContent('500 m'), { timeout: 3000 });
  expect(screen.getByText(/Your rider brings your order/)).toBeVisible();
});

it('cancels only after asking', async () => {
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  on('POST /commerce/orders/o1/cancel', refuse(409, 'This order can no longer be cancelled.'));
  const { act, set } = show(order('PLACED', { cancellable: true }));
  const cancel = await screen.findByRole('button', { name: 'Cancel order' });
  await act.click(cancel);
  expect(callsTo('POST /commerce/orders/o1/cancel')).toHaveLength(0);
  await act.click(cancel);
  expect(await screen.findByText('This order can no longer be cancelled.')).toBeVisible();
  const cancelled = order('CANCELLED', { cancelReason: 'Cancelled by you.', paymentStatus: 'REFUND_PENDING', couponCode: 'WELCOME50' });
  set(cancelled);
  on('POST /commerce/orders/o1/cancel', cancelled);
  const done = hold('POST /commerce/orders/o1/cancel');
  await act.click(cancel);
  expect(await screen.findByRole('button', { name: 'Cancelling…' })).toBeDisabled();
  done();
  expect(await screen.findByText('Cancelled by you.')).toBeVisible();
  expect(screen.getByText(/refund of ₹85 is on its way/)).toBeVisible();
});

const checkout = (provider: 'mock' | 'razorpay') => ({
  provider, key: 'k', gatewayOrderId: 'g1', amount: 8500, dueAt: new Date(Date.now() + 600_000).toISOString(),
});
const unpaid = (provider: 'mock' | 'razorpay') => order('PENDING_PAYMENT', { paymentMethod: 'ONLINE', checkout: checkout(provider) });

it('opens the test payment by itself after checkout, and confirms it', async () => {
  const { act, set } = show(unpaid('mock'), { payNow: true });
  await act.click(await screen.findByRole('button', { name: 'Close' }));
  await act.click(screen.getByRole('button', { name: 'Pay ₹85' }));
  on('POST /commerce/orders/o1/payment', null);
  set(order('PLACED', { paymentMethod: 'ONLINE', paymentStatus: 'PAID' }));
  const confirmed = hold('POST /commerce/orders/o1/payment');
  await act.click(await screen.findByRole('button', { name: 'Approve ₹85' }));
  expect(await screen.findByRole('button', { name: 'Confirming…' })).toBeDisabled();
  confirmed();
  expect(await screen.findByRole('heading', { name: 'Order placed' })).toBeVisible();
  expect(callsTo('POST /commerce/orders/o1/payment')[0]!.body).toMatchObject({ signature: 'mock' });
  expect(screen.getByText(/Paid online/)).toBeVisible();
});

it('pays with Razorpay, unless the customer closes its window or it does not load', async () => {
  const { act } = show(unpaid('razorpay'));
  const pay = await screen.findByRole('button', { name: 'Pay ₹85' });
  await act.click(pay);
  const script = () => document.head.querySelector<HTMLScriptElement>('script[src*="razorpay"]')!;
  script().onerror!(new Event('error'));
  expect(await screen.findByText(/Something went wrong/)).toBeVisible();

  let options: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  await act.click(pay);
  window.Razorpay = class {
    constructor(o: object) {
      options = o;
    }
    open() {}
  };
  script().onload!(new Event('load'));
  await waitFor(() => expect(options).toMatchObject({ order_id: 'g1', amount: 8500, description: 'Order JPTEST22' }));
  options.modal.ondismiss();
  await waitFor(() => expect(pay).toBeEnabled());
  expect(callsTo('POST /commerce/orders/o1/payment')).toHaveLength(0);

  on('POST /commerce/orders/o1/payment', null);
  options = undefined;
  await act.click(pay);
  await waitFor(() => expect(options).toBeDefined());
  options.handler({ razorpay_payment_id: 'pay_1', razorpay_signature: 's' });
  await waitFor(() => expect(callsTo('POST /commerce/orders/o1/payment')[0]?.body).toEqual({ paymentId: 'pay_1', signature: 's' }));
  delete window.Razorpay;
  script().remove();
});

it('explains a payment that could not start, and a finished refund', async () => {
  const { change } = show(order('PENDING_PAYMENT', { paymentMethod: 'ONLINE' }));
  expect(await screen.findByText(/could not start the payment/)).toBeVisible();
  await change(order('CANCELLED', { paymentStatus: 'REFUNDED', paymentMethod: 'ONLINE' }));
  expect(await screen.findByText('We have refunded ₹85.')).toBeVisible();
});

it('offers to try again when an order does not load', async () => {
  signIn();
  on('GET /commerce/orders/o1', order('DELIVERED'));
  failOnce('GET /commerce/orders/o1');
  const { act } = open('/orders/o1');
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Delivered' })).toBeVisible();
});

it('searches and filters earlier orders', async () => {
  signIn();
  const many = Array.from({ length: 20 }, (_, i) => order('DELIVERED', { id: `o${i}`, number: `JP${i}` }));
  on('GET /commerce/orders', (call) => {
    if (call.query.get('q') === 'rice') return [];
    return call.query.get('page') === '0' ? many : [order('CANCELLED', { id: 'old', number: 'JPOLD' })];
  });
  failOnce('GET /commerce/orders');
  const { act } = open('/orders');
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findAllByTestId('order')).toHaveLength(20);
  const older = hold('GET /commerce/orders');
  await act.click(screen.getByRole('button', { name: 'Show older orders' }));
  expect(await screen.findByRole('button', { name: 'Loading…' })).toBeDisabled();
  older();
  expect(await screen.findByText(/JPOLD/)).toBeVisible();

  await act.type(screen.getByLabelText('Search your orders'), 'rice');
  expect(await screen.findByText('No orders match this search.')).toBeVisible();
  expect(screen.getByTestId('address')).toHaveTextContent('/orders?item=rice');
  await act.clear(screen.getByLabelText('Search your orders'));
  expect(await screen.findAllByTestId('order')).toHaveLength(21);
  await act.type(screen.getByLabelText('Search your orders'), 'rice');
  await act.click(await screen.findByRole('button', { name: 'Clear the filters' }));
  await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent(/^\/orders$/));

  on('GET /commerce/orders', []);
  await act.selectOptions(screen.getByLabelText('Period'), 'Choose dates');
  expect(await screen.findByLabelText('From')).toBeVisible();
});

it('says so when nothing was ordered yet', async () => {
  signIn();
  on('GET /commerce/orders', []);
  open('/orders');
  expect(await screen.findByText('You have not ordered anything yet.')).toBeVisible();
});
