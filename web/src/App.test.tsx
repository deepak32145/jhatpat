import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useAuth } from './lib/auth.ts';
import { open, signIn, token } from './test/app.tsx';
import { order, user } from './test/data.ts';
import { callsTo, on, refuse } from './test/server.ts';
import { FakeSocket } from './test/socket.ts';

it('shows who may see what', async () => {
  const view = open('/account');
  await view.act.click(screen.getAllByRole('button', { name: 'Sign in' }).at(-1)!);
  expect(screen.getByRole('dialog', { name: 'Sign in' })).toBeVisible();
  view.unmount();
  signIn();
  open('/admin');
  expect(screen.getByText('You do not have access to this page.')).toBeVisible();
});

it('has a page for addresses that do not exist', () => {
  open('/nowhere');
  expect(screen.getByText('This page does not exist.')).toBeVisible();
});

it('restores the session, and shows a page only then', async () => {
  useAuth.setState({ status: 'loading' });
  on('GET /commerce/orders', []);
  on('POST /identity/auth/refresh', () => ({ accessToken: token(), user: user() }));
  open('/orders');
  expect(screen.getByText('Loading…')).toBeVisible();
  expect(await screen.findByRole('heading', { name: 'Your orders' })).toBeVisible();
});

it('treats a visitor as signed out when the session cannot be restored', async () => {
  useAuth.setState({ status: 'loading' });
  on('POST /identity/auth/refresh', refuse(500, 'Down.'));
  open('/account');
  expect(await screen.findByText('Sign in to continue.')).toBeVisible();
});

it('survives a page that breaks', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  signIn();
  on('GET /commerce/orders/o1', { ...order('PLACED'), items: null });
  const { act } = open('/orders/o1');
  expect(await screen.findByText('This page ran into a problem.')).toBeVisible();
  // jsdom cannot reload; this only proves that the button does not fail.
  await act.click(screen.getByRole('button', { name: 'Reload' }));
  await act.click(screen.getByRole('link', { name: 'jhatpat' }));
  expect(screen.queryByText('This page ran into a problem.')).toBeNull();
});

it('keeps one live connection with a fresh token, and reads again after a gap', async () => {
  signIn();
  on('GET /commerce/orders', []);
  const { unmount } = open('/orders');
  await screen.findByText('You have not ordered anything yet.');
  const socket = FakeSocket.last;
  const tokenNow = () => new Promise<string>((resolve) => socket.options.auth((d) => resolve(d.token)));
  expect(await tokenNow()).toBe(useAuth.getState().token);
  for (const old of [token(10), 'not a token']) {
    useAuth.setState({ token: old });
    on('POST /identity/auth/refresh', { accessToken: 'fresh', user: user() });
    expect(await tokenNow()).toBe('fresh');
  }
  useAuth.setState({ token: null });
  on('POST /identity/auth/refresh', refuse(500, 'Down.'));
  expect(await tokenNow()).toBe('');

  const before = callsTo('GET /commerce/orders').length;
  await socket.fire('connect');
  expect(callsTo('GET /commerce/orders')).toHaveLength(before);
  await socket.fire('connect');
  await waitFor(() => expect(callsTo('GET /commerce/orders')).toHaveLength(before + 1));

  await socket.fire('disconnect', 'transport close');
  expect(socket.connects).toBe(0);
  await socket.fire('disconnect', 'io server disconnect');
  expect(socket.connects).toBe(1);
  await socket.fire('connect_error');
  socket.active = false;
  vi.useFakeTimers();
  await socket.fire('connect_error');
  act(() => void vi.advanceTimersByTime(5000));
  vi.useRealTimers();
  expect(socket.connects).toBe(2);
  unmount();
  expect(socket.connected).toBe(false);
});

it('starts in the page, and forgets the data of the person before', async () => {
  document.body.innerHTML = '<div id="root"></div>';
  on('GET /commerce/orders', refuse(400, 'No.'));
  window.history.pushState({}, '', '/orders');
  await act(async () => void (await import('./main.tsx')));
  expect(screen.getByText('Sign in to continue.')).toBeVisible();
  act(() => signIn());
  expect(await screen.findByText('No.')).toBeVisible();
  // A refusal is final; a fault of the server is worth two more tries.
  expect(callsTo('GET /commerce/orders').length).toBeLessThanOrEqual(2);
  on('GET /commerce/orders', refuse(500, 'Broken.'));
  const before = callsTo('GET /commerce/orders').length;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(callsTo('GET /commerce/orders').length).toBeGreaterThan(before + 1), { timeout: 4000 });
  await act(async () => useAuth.getState().signedOut());
  expect(screen.getByText('Sign in to continue.')).toBeVisible();
  document.body.innerHTML = '';
});
