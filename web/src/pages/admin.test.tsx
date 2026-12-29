import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { open, signIn } from '../test/app.tsx';
import { ITEMS, order, withRider } from '../test/data.ts';
import { callsTo, failOnce, hold, on, refuse } from '../test/server.ts';

const stock = [
  { ...ITEMS[0], active: true, available: 60 },
  { ...ITEMS[1], active: false, price: null, mrp: null, available: 0 },
];

beforeEach(() => {
  signIn('ADMIN');
  on('GET /commerce/admin/summary', { today: { DELIVERED: 4, CANCELLED: 1, PLACED: 2, PACKING: 0, READY: 0, OUT_FOR_DELIVERY: 0, PENDING_PAYMENT: 0 }, deliveredValue: 90_000 });
  on('GET /commerce/admin/orders', []);
  on('GET /commerce/admin/stores/:id/inventory', stock);
});

it('moves orders along and shows where the rider is', async () => {
  on('GET /commerce/admin/orders', [
    order('PLACED', { id: 'a', number: 'JPA', cancellable: true }),
    order('PACKING', { id: 'b', number: 'JPB', ...withRider({ arrivedAt: 'x' }), paymentMethod: 'ONLINE' }),
    order('READY', { id: 'c', number: 'JPC', ...withRider(), rider: { name: '', phone: '+91' } }),
    order('OUT_FOR_DELIVERY', { id: 'd', number: 'JPD', ...withRider() }),
    order('OUT_FOR_DELIVERY', { id: 'e', number: 'JPE', rider: { name: '', phone: '+911' } }),
  ]);
  failOnce('GET /commerce/admin/orders');
  const { act } = open('/');
  await act.click(screen.getByRole('link', { name: 'Active orders' }));
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  const ticket = async (number: string) => (await screen.findByRole('heading', { name: number })).closest('article')!;
  expect(within(await ticket('JPA')).getByText('Waiting for a rider to accept')).toBeVisible();
  expect(within(await ticket('JPB')).getByText('Ravi is at the store')).toBeVisible();
  expect(within(await ticket('JPC')).getByText('The rider has accepted the order')).toBeVisible();
  expect(within(await ticket('JPD')).getByText('With Ravi')).toBeVisible();
  expect(within(await ticket('JPE')).getByText('With +911')).toBeVisible();
  expect(screen.getByText('₹900')).toBeVisible();

  on('POST /commerce/admin/orders/:id/status', null);
  await act.click(within(await ticket('JPA')).getByRole('button', { name: 'Start packing' }));
  await waitFor(() => expect(callsTo('POST /commerce/admin/orders/a/status')[0]?.body).toEqual({ status: 'PACKING' }));
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await act.click(within(await ticket('JPD')).getByRole('button', { name: 'Mark delivered' }));
  expect(callsTo('POST /commerce/admin/orders/d/status')).toHaveLength(0);
  on('POST /commerce/admin/orders/:id/status', refuse(409, 'This order has already moved on.'));
  await act.click(within(await ticket('JPA')).getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByText('This order has already moved on.')).toBeVisible();
  expect(callsTo('POST /commerce/admin/orders/a/status').at(-1)!.body).toEqual({ status: 'CANCELLED' });
});

it('lists finished orders, of one store or of all', async () => {
  const { act } = open('/admin');
  await act.click(await screen.findByRole('button', { name: 'Finished orders' }));
  expect(await screen.findByText('No finished orders yet.')).toBeVisible();
  on('GET /commerce/admin/orders', [order('DELIVERED', { paymentStatus: 'REFUND_PENDING' })]);
  failOnce('GET /commerce/admin/orders');
  await act.selectOptions(screen.getByLabelText('Store'), 'dwarka');
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('refund pending')).toBeVisible();
  expect(callsTo('GET /commerce/admin/orders').at(-1)!.query.get('storeId')).toBe('dwarka');
  await act.selectOptions(screen.getByLabelText('Store'), 'All stores');
  expect(screen.getByTestId('address')).toHaveTextContent(/^\/admin$/);
});

it('changes prices and stock', async () => {
  failOnce('GET /commerce/admin/stores/saket/inventory');
  const { act } = open('/admin');
  await act.click(await screen.findByRole('button', { name: 'Products and stock' }));
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  const price = await screen.findByLabelText('Price of Toned Milk');
  expect(price).toHaveValue(28);
  expect(screen.getByText('Not sold here')).toBeVisible();
  expect(screen.getByText(/Hidden/)).toBeVisible();
  const save = screen.getAllByRole('button', { name: 'Save' })[0]!;
  expect(save).toBeDisabled();
  await act.clear(price);
  await act.type(price, '29.5');
  const mrp = screen.getByLabelText('MRP of Toned Milk');
  await act.clear(mrp);
  await act.type(mrp, '32');
  const delta = screen.getByLabelText('Change stock of Toned Milk');
  await act.type(delta, '-5');
  on('PATCH /commerce/admin/stores/saket/inventory/milk', null);
  await act.click(save);
  await waitFor(() => expect(delta).toHaveValue(null));
  expect(callsTo('PATCH /commerce/admin/stores/saket/inventory/milk')[0]!.body).toEqual({ price: 2950, mrp: 3200, stockDelta: -5 });
  await act.type(screen.getByLabelText('Search stock'), 'm');
  await waitFor(() => expect(callsTo('GET /commerce/admin/stores/saket/inventory').at(-1)!.query.get('q')).toBe('m'));
});

it('adds and edits products', async () => {
  const { act } = open('/admin');
  await act.click(await screen.findByRole('button', { name: 'Products and stock' }));
  await act.click(await screen.findByRole('button', { name: 'Add product' }));
  await act.type(screen.getByLabelText('Name'), 'Fresh Paneer!');
  await act.type(screen.getByLabelText('Brand'), 'Doodhwala');
  await act.type(screen.getByLabelText('Pack size'), '200 g');
  await screen.findByRole('option', { name: 'Fruits' });
  await act.selectOptions(screen.getByLabelText('Category'), 'fruits');
  on('PUT /commerce/admin/products/:id', refuse(400, 'Give it a picture.'));
  await act.click(screen.getByRole('button', { name: 'Save product' }));
  expect(await screen.findByText('Give it a picture.')).toBeVisible();
  on('PUT /commerce/admin/products/:id', null);
  await act.click(screen.getByRole('button', { name: 'Save product' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(callsTo('PUT /commerce/admin/products/doodhwala-fresh-paneer-200-g').at(-1)!.body).toMatchObject({
    name: 'Fresh Paneer!', categoryId: 'fruits', imageUrl: null, active: true,
  });

  await act.click(screen.getByRole('button', { name: 'Edit Salted Butter' }));
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  await act.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('needs a store to work with', async () => {
  on('GET /commerce/stores', []);
  failOnce('GET /commerce/stores');
  const { act } = open('/admin');
  await act.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Add a store to the database first.')).toBeVisible();
});

it('leaves it to the server to refuse a product without a category', async () => {
  const arrive = hold('GET /commerce/categories');
  const { act } = open('/admin');
  await act.click(await screen.findByRole('button', { name: 'Products and stock' }));
  await act.click(await screen.findByRole('button', { name: 'Add product' }));
  await act.type(screen.getByLabelText('Name'), 'Paneer');
  await act.type(screen.getByLabelText('Pack size'), '200 g');
  on('PUT /commerce/admin/products/paneer-200-g', refuse(400, 'Choose a category.'));
  await act.click(screen.getByRole('button', { name: 'Save product' }));
  expect(await screen.findByText('Choose a category.')).toBeVisible();
  expect(callsTo('PUT /commerce/admin/products/paneer-200-g')[0]!.body.categoryId).toBe('');
  arrive();
});
