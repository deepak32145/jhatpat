import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Offer, Order, RiderBoard } from '../lib/types.ts';
import { addDays, today } from '../lib/period.ts';
import { rideFor } from '../test/clock.ts';
import { open, signIn } from '../test/app.tsx';
import { board, order, ROUTE, withRider } from '../test/data.ts';
import { callsTo, failOnce, hold, on, refuse } from '../test/server.ts';
import { FakeSocket } from '../test/socket.ts';

const total = (amount: number, deliveries = 2) => ({ amount, deliveries, meters: 5600 });
const EARNINGS = {
  today: total(5400), ever: total(90_000, 31), period: total(5400, 1), perDelivery: 2000, perKm: 600,
  days: [{ date: addDays(today(), -1), ...total(2600, 1) }, { date: today(), ...total(2800, 1) }],
};
const delivery = (id: string) => ({
  id, number: `JP${id}`, storeName: 'Saket', area: 'Hauz Khas', at: '2026-12-28T10:00:00.000Z', meters: 2400, amount: 3400,
});
const offer = (over: Partial<Offer> = {}): Offer => ({
  id: 'o1', number: 'JPTEST22', status: 'PLACED', storeName: 'Saket', area: 'Hauz Khas', itemCount: 2, total: 8500, paymentMethod: 'COD', meters: 940, pay: 2600, ...over,
});

let now: RiderBoard;
const startedAt = '2026-12-28T10:02:30.000Z';
/** The rider's own view of an order: without the code. */
const mine = (status: Order['status'], progress = {}) => order(status, { ...withRider(progress), deliveryCode: null });
const step = (path: string, next: Order) =>
  on(`${path.startsWith('PUT') ? path : `POST ${path}`}`.replace('~', '/commerce/rider/orders/o1'), () => {
    now = { ...now, active: next, offers: [] };
    return next;
  });

beforeEach(() => {
  signIn('RIDER');
  now = board({ offers: [offer()] });
  on('GET /commerce/rider/board', () => now);
  on('GET /commerce/rider/earnings', EARNINGS);
  on('GET /commerce/rider/deliveries', { deliveries: [delivery('1')], hasMore: false });
  on('GET /commerce/orders/o1/route', ROUTE);
});

it('rides a demo order to the store and to the customer', async () => {
  const { act } = open('/');
  await act.click(await screen.findByRole('link', { name: 'Deliveries 1 waiting' }));
  expect(await screen.findByText(/About 940 m and ₹26, plus your way/)).toBeVisible();
  expect(screen.getByText('1 order is waiting for a rider.')).toBeInTheDocument();
  expect(screen.getByText(/Not packed yet · 2 items · collect ₹85/)).toBeVisible();
  step('~/claim', mine('PLACED'));
  await act.click(screen.getByRole('button', { name: 'Accept' }));

  // Where from?
  expect(await screen.findByText('Where are you now?')).toBeVisible();
  const map = await screen.findByRole('application');
  fireEvent.click(map, { clientX: 50, clientY: 50 });
  await act.click(await screen.findByRole('button', { name: 'Clear the pin' }));
  fireEvent.click(map, { clientX: 60, clientY: 60 });
  step('PUT ~/trip-start', mine('PACKING', { startedAt }));
  const found = hold('PUT /commerce/rider/orders/o1/trip-start');
  await act.click(await screen.findByRole('button', { name: 'Start trip from the pin' }));
  expect(await screen.findByRole('button', { name: 'Finding the way…' })).toBeDisabled();
  found();

  // The scooter, with its pedals.
  const gas = await screen.findByRole('button', { name: 'Accelerate' });
  expect(await screen.findByText('Turn left')).toBeVisible();
  fireEvent.pointerDown(gas, { pointerId: 1 });
  await rideFor(5);
  fireEvent.pointerUp(gas);
  const speed = () => Number(screen.getByTestId('speed').textContent);
  expect(speed()).toBeGreaterThan(20);
  const brake = screen.getByRole('button', { name: 'Brake' });
  fireEvent.keyDown(brake, { key: ' ' });
  await rideFor(3);
  fireEvent.keyUp(brake, { key: ' ' });
  expect(speed()).toBe(0);
  fireEvent.pointerDown(gas, { pointerId: 1 });
  fireEvent.pointerCancel(gas);
  fireEvent.contextMenu(gas);
  fireEvent.keyDown(gas, { key: 'Enter' });
  fireEvent.keyUp(gas, { key: 'Enter' });

  // The arrow keys do the same, but not while typing.
  fireEvent.keyDown(window, { key: 'ArrowUp' });
  fireEvent.keyDown(window, { key: 'x' });
  await rideFor(2);
  fireEvent.keyUp(window, { key: 'ArrowUp' });
  expect(speed()).toBeGreaterThan(0);
  fireEvent.keyDown(window, { key: 'ArrowDown' });
  await rideFor(2);
  fireEvent.blur(window);
  expect(speed()).toBe(0);
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'ArrowUp' });
  await rideFor(1);
  expect(speed()).toBe(0);
  // Standing still, the position is repeated only now and then.
  const sent = FakeSocket.last.positions().length;
  await rideFor(6);
  expect(FakeSocket.last.positions().length).toBeLessThanOrEqual(sent + 2);

  await act.click(screen.getByRole('button', { name: 'Cruise at 40' }));
  await act.click(screen.getByRole('button', { name: '10 times faster' }));
  await rideFor(20);
  expect(screen.getByText('You have arrived')).toBeVisible();
  expect(FakeSocket.last.positions().at(-1)).toMatchObject({ orderId: 'o1', leg: 'PICKUP', pace: 10 });

  step('~/at-store', mine('PACKING', { startedAt, arrivedAt: startedAt }));
  await act.click(await screen.findByRole('button', { name: 'I am at the store' }));
  const pickUp = await screen.findByRole('button', { name: 'I have picked up the order' });
  expect(pickUp).toBeDisabled();
  expect(screen.getByText(/The store is packing the order/)).toBeVisible();
  now = { ...now, active: mine('READY', { startedAt, arrivedAt: startedAt }) };
  await FakeSocket.last.fire('order:updated');
  await waitFor(() => expect(pickUp).toBeEnabled());

  // The way to the customer begins at once.
  step('~/pickup', mine('OUT_FOR_DELIVERY', { startedAt, arrivedAt: startedAt }));
  await act.click(pickUp);
  await act.click(await screen.findByRole('button', { name: 'Cruise at 40' }));
  await act.click(screen.getByRole('button', { name: '10 times faster' }));
  await rideFor(20);
  expect(FakeSocket.last.positions().at(-1)).toMatchObject({ leg: 'DELIVERY' });
  expect(screen.getByText("At the customer's door")).toBeVisible();

  on('POST /commerce/rider/orders/o1/deliver', refuse(400, 'That is not the code.'));
  await act.type(await screen.findByLabelText(/Customer's delivery code/), '1234');
  await act.click(screen.getByRole('button', { name: 'Complete delivery' }));
  expect(await screen.findByText('That is not the code.')).toBeVisible();
  on('POST /commerce/rider/orders/o1/deliver', () => {
    now = board();
    return {};
  });
  await act.click(screen.getByRole('button', { name: 'Complete delivery' }));
  expect(await screen.findByText(/No orders right now/)).toBeVisible();
}, 20_000);

it('carries on after a reload, from where the scooter was', async () => {
  now = board({ active: mine('PLACED', { startedAt }) });
  const view = open('/rider');
  await screen.findByRole('button', { name: /^Start trip to the store/ });
  FakeSocket.last.lastLocation = { leg: 'PICKUP', lat: 1, lng: 1, at: 1, covered: 500, elapsed: 60 };
  await FakeSocket.last.fire('connect');
  await view.act.click(await screen.findByRole('button', { name: 'Continue trip to the store · 610 m' }));
  FakeSocket.last.acceptsLocations = false;
  await rideFor(1);
  expect(await screen.findByTestId('distance-covered')).toHaveTextContent('500 m');
  view.unmount();
  now = board({ active: mine('OUT_FOR_DELIVERY') });
  const { act } = open('/rider');
  await act.click(await screen.findByRole('button', { name: /^Start trip to the customer/ }));
  expect(await screen.findByTestId('distance-covered')).toHaveTextContent('0 m');
});

it('goes straight to the pickup when the rider is at the store already', async () => {
  now = board({ active: mine('PLACED') });
  const { act } = open('/rider');
  on('POST /commerce/rider/orders/o1/at-store', refuse(500, 'Try once more.'));
  await act.click(await screen.findByRole('button', { name: 'I am already at the store' }));
  expect(await screen.findByText('Try once more.')).toBeVisible();
  step('~/at-store', mine('PLACED', { arrivedAt: startedAt }));
  await act.click(screen.getByRole('button', { name: 'I am already at the store' }));
  expect(await screen.findByText(/has not started packing yet/)).toBeVisible();
});

it('gives an order back only after asking', async () => {
  now = board({ active: mine('PACKING') });
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  const { act } = open('/rider');
  await act.click(await screen.findByRole('button', { name: 'Give this order back' }));
  expect(callsTo('POST /commerce/rider/orders/o1/release')).toHaveLength(0);
  on('POST /commerce/rider/orders/o1/release', () => {
    now = board({ offers: [offer({ status: 'READY', itemCount: 1, paymentMethod: 'ONLINE' }), offer({ id: 'o2' })], cancelled: 'JPOLD' });
    return null;
  });
  await act.click(screen.getByRole('button', { name: 'Give this order back' }));
  expect(await screen.findByText('Order JPOLD was cancelled. You do not need to go there any more.')).toBeVisible();
  expect(screen.getByText('2 orders are waiting for a rider.')).toBeInTheDocument();
  expect(screen.getByText(/Packed · 1 item · already paid/)).toBeVisible();
  on('POST /commerce/rider/orders/o2/claim', refuse(409, 'This order is no longer available.'));
  await act.click(screen.getAllByRole('button', { name: 'Accept' })[1]!);
  expect(await screen.findByText('This order is no longer available.')).toBeVisible();
});

it('says when the way cannot be loaded, the board, or the earnings', async () => {
  now = board({ active: mine('OUT_FOR_DELIVERY') });
  failOnce('GET /commerce/orders/o1/route', 'No way found.');
  failOnce('GET /commerce/rider/earnings', 'No sums today.');
  failOnce('GET /commerce/rider/board', 'No board today.');
  const { act } = open('/rider');
  await screen.findByText('No board today.');
  await act.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('No way found.');
  for (const button of await screen.findAllByRole('button', { name: 'Try again' })) await act.click(button);
  expect(await screen.findByRole('button', { name: /^Start trip to the customer/ })).toBeVisible();
  expect(await screen.findByText('₹54')).toBeVisible();
});

function gps() {
  let found: (p: object) => void = () => undefined;
  let failed: () => void = () => undefined;
  const clearWatch = vi.fn();
  vi.stubGlobal('navigator', {
    userAgent: navigator.userAgent,
    clipboard: navigator.clipboard,
    geolocation: {
      getCurrentPosition: (f: (p: object) => void) => f({ coords: { latitude: 28.52, longitude: 77.21 } }),
      watchPosition: (f: typeof found, e: typeof failed) => {
        [found, failed] = [f, e];
        return 7;
      },
      clearWatch,
    },
  });
  return {
    clearWatch,
    at: (latitude: number, more = {}) => waitFor(() => found({ coords: { latitude, longitude: 77.21, speed: null, heading: null, ...more } })),
    fail: () => waitFor(() => failed()),
  };
}

it('starts a demo ride from the position of the phone', async () => {
  gps();
  let answer!: () => void;
  const read = navigator.geolocation.getCurrentPosition;
  navigator.geolocation.getCurrentPosition = (found) => void (answer = () => read(found));
  now = board({ active: { ...mine('PLACED'), paymentMethod: 'ONLINE' } });
  const { act } = open('/rider');
  await act.click(await screen.findByRole('button', { name: 'Use my current location' }));
  expect(await screen.findByRole('button', { name: 'Finding you…' })).toBeDisabled();
  answer();
  expect(await screen.findByRole('button', { name: 'Start trip from the pin' })).toBeVisible();
  expect(screen.getByText('Already paid. Collect nothing.')).toBeVisible();
});

it('shares the real position when it is not a demo', async () => {
  const phone = gps();
  now = board({ active: mine('PLACED'), demoRide: false });
  const { act, unmount } = open('/rider');
  await screen.findByRole('link', { name: 'Directions' });
  await phone.fail();
  expect(await screen.findByText(/Turn on location access/)).toBeVisible();
  // The first position is where the way to the store begins.
  step('PUT ~/trip-start', mine('PACKING', { startedAt }));
  await phone.at(28.52);
  await waitFor(() => expect(callsTo('PUT /commerce/rider/orders/o1/trip-start')).toHaveLength(1));
  expect(callsTo('PUT /commerce/rider/orders/o1/trip-start')[0]!.body).toEqual({ lat: 28.52, lng: 77.21 });
  await waitFor(() => expect(callsTo('GET /commerce/orders/o1/route')).toHaveLength(1));
  await waitFor(async () => {
    await phone.at(28.524, { speed: 10, heading: 0 });
    expect(FakeSocket.last.positions().at(-1)).toMatchObject({ leg: 'PICKUP', speed: 36, heading: 0, covered: expect.any(Number) });
  });
  expect(await screen.findByText(/min away$/)).toBeVisible();
  // Not heard of the claim yet: the same position goes out again soon.
  FakeSocket.last.acceptsLocations = false;
  await phone.at(28.525);
  const sent = FakeSocket.last.positions().length;
  await waitFor(() => expect(FakeSocket.last.positions().length).toBeGreaterThan(sent), { timeout: 3000 });

  step('~/at-store', mine('READY', { startedAt, arrivedAt: startedAt }));
  await act.click(screen.getByRole('button', { name: 'I am at the store' }));
  step('~/pickup', mine('OUT_FOR_DELIVERY', { startedAt, arrivedAt: startedAt }));
  await act.click(await screen.findByRole('button', { name: 'I have picked up the order' }));
  expect(await screen.findByLabelText(/Customer's delivery code/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Directions' })).toHaveAttribute('href', expect.stringContaining('28.6519,77.1629'));
  await phone.at(28.525);
  await phone.at(28.53);
  expect(await screen.findByText("At the customer's door")).toBeVisible();
  unmount();
  expect(phone.clearWatch).toHaveBeenCalledWith(7);
}, 15_000);

it('keeps the position until there is a connection', async () => {
  const phone = gps();
  now = board({ active: mine('OUT_FOR_DELIVERY'), demoRide: false });
  open('/rider');
  await screen.findByLabelText(/Customer's delivery code/);
  FakeSocket.last.connected = false;
  await phone.at(28.52);
  expect(FakeSocket.last.positions()).toHaveLength(0);
});

it('shows earnings with a chart, a table and all deliveries', async () => {
  on('GET /commerce/rider/deliveries', (call) => ({ deliveries: [delivery(call.query.get('page')!)], hasMore: call.query.get('page') === '0' }));
  failOnce('GET /commerce/rider/deliveries', 'The list is late.');
  const { act } = open('/rider');
  await screen.findByText('The list is late.');
  await act.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Latest deliveries')).toBeVisible();
  failOnce('GET /commerce/rider/earnings');
  await act.click(screen.getByRole('link', { name: 'See all earnings' }));
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  const bars = await screen.findAllByTestId('bar');
  expect(bars).toHaveLength(7);
  fireEvent.pointerEnter(bars[3]!);
  fireEvent.pointerDown(bars[3]!);
  expect(screen.getByText(/^0 deliveries/)).toBeVisible();
  fireEvent.pointerEnter(bars[6]!);
  expect(within(bars[6]!.closest('figure')!).getByText(/^1 delivery/)).toBeVisible();
  fireEvent.pointerLeave(bars[3]!.parentElement!.parentElement!);
  expect(within(bars[6]!.closest('figure')!).queryByText(/^1 delivery/)).toBeNull();
  const more = hold('GET /commerce/rider/deliveries');
  await act.click(screen.getByRole('button', { name: 'Show more' }));
  expect(await screen.findByRole('button', { name: 'Loading…' })).toBeDisabled();
  more();
  expect(await screen.findByText(/JP1 ·/)).toBeVisible();
  expect(screen.getByText(/You earn ₹20 per delivery plus ₹6/)).toBeVisible();

  const period = screen.getByLabelText('Period');
  await act.selectOptions(period, 'Choose dates');
  expect(await screen.findByText('Earned, chosen dates')).toBeVisible();
  fireEvent.change(await screen.findByLabelText('From'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-20' } });
  await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('period=custom&from=2026-12-01&to=2026-12-20'));
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '' } });
  await waitFor(() => expect(screen.getByTestId('address')).not.toHaveTextContent('from='));

  on('GET /commerce/rider/deliveries', { deliveries: [], hasMore: false });
  await act.selectOptions(screen.getByLabelText('Period'), 'Today');
  expect(await screen.findByText('No deliveries in this period.')).toBeVisible();
  expect(within(screen.getByRole('main')).getAllByTestId('earned')).toHaveLength(2);
  await act.selectOptions(screen.getByLabelText('Period'), 'All time');
  expect(await screen.findByText('Your finished deliveries appear here.')).toBeVisible();
});

it('ignores dates and periods in the address that make no sense', async () => {
  open('/rider/earnings?period=custom&from=x&to=y');
  expect(await screen.findByLabelText('From')).toHaveValue('');
});
it('falls back to the usual period', async () => {
  open('/rider/earnings?period=toString');
  expect(await screen.findByLabelText('Period')).toHaveValue('7');
});
