import { expect, it } from 'vitest';
import { feed } from './feed.ts';
import type { Order } from './types.ts';

const minute = (n: number) => new Date(Date.UTC(2026, 0, 1, 10, n)).toISOString();
const order = (over: Partial<Order>) =>
  ({
    status: 'PLACED',
    history: [{ status: 'PLACED', at: minute(0) }],
    store: { name: 'Saket' },
    rider: null,
    pickup: null,
    ...over,
  }) as Order;

it('shows what happened first and then what is to come', () => {
  const steps = feed(order({}));
  expect(steps.filter((s) => s.at).map((s) => s.text)).toEqual(['Order placed and sent to all riders']);
  expect(steps).toHaveLength(8);
});

it('puts the packing and the rider in the order in which they happened', () => {
  const steps = feed(
    order({
      status: 'OUT_FOR_DELIVERY',
      history: [
        { status: 'PLACED', at: minute(0) },
        { status: 'PACKING', at: minute(1) },
        { status: 'READY', at: minute(9) },
        { status: 'OUT_FOR_DELIVERY', at: minute(12) },
      ],
      rider: { name: 'Ravi', phone: '' },
      // Never set off, because he was at the store already.
      pickup: { acceptedAt: minute(3), startedAt: null, arrivedAt: minute(4) },
    }),
  );
  expect(steps.map((s) => s.text)).toEqual([
    'Order placed and sent to all riders',
    'Saket store starts packing',
    'Ravi accepted your order',
    'Ravi reaches the store',
    'Your items are packed',
    'Ravi picks up your order and rides to you',
    'Delivered',
  ]);
  expect(steps.at(-1)!.at).toBeNull();
});

it('ends with a cancellation', () => {
  const history: Order['history'] = [{ status: 'PLACED', at: minute(0) }, { status: 'CANCELLED', at: minute(2) }];
  expect(feed(order({ status: 'CANCELLED', history })).map((s) => s.text)).toEqual(['Order placed and sent to all riders', 'Cancelled']);
});
