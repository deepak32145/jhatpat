import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import { signIn } from '../test/app.tsx';
import { FakeWorker, rideFor } from '../test/clock.ts';
import { order, ROUTE } from '../test/data.ts';
import { FakeSocket } from '../test/socket.ts';
import { useRealtime, useRiderLocation, useShareGps } from './realtime.ts';
import { useScooter } from './scooter.ts';
import { measure } from './trip.ts';

/** The live connection of someone who is signed in. */
function connection() {
  signIn();
  const client = new QueryClient();
  renderHook(() => useRealtime(), { wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children) });
  return FakeSocket.last;
}

it('asks for the last position as soon as there is a connection', async () => {
  const socket = connection();
  socket.connected = false;
  socket.lastLocation = { leg: 'DELIVERY', at: 1, covered: 5 };
  const { result } = renderHook(() => useRiderLocation(order('OUT_FOR_DELIVERY')));
  expect(result.current).toBeNull();
  expect(socket.sent).toHaveLength(0);
  await socket.fire('connect');
  expect(result.current).toMatchObject({ covered: 5 });
});

it('repeats the position of a phone that stands still, once there is one', () => {
  vi.useFakeTimers();
  let found!: (p: object) => void;
  vi.stubGlobal('navigator', {
    userAgent: navigator.userAgent,
    geolocation: { watchPosition: (f: typeof found) => void (found = f), clearWatch: () => undefined },
  });
  const socket = connection();
  const { unmount } = renderHook(() => useShareGps(order('OUT_FOR_DELIVERY'), undefined));
  act(() => void vi.advanceTimersByTime(10_000));
  expect(socket.positions()).toHaveLength(0);
  act(() => found({ coords: { latitude: 1, longitude: 2, speed: null, heading: NaN } }));
  act(() => void vi.advanceTimersByTime(10_000));
  expect(socket.positions()).toHaveLength(2);
  expect(socket.positions()[1]).toEqual({ orderId: 'o1', leg: 'DELIVERY', lat: 1, lng: 2 });
  unmount();
  vi.useRealTimers();
});

it('sends the scooter again at the next second when it was not accepted', async () => {
  const track = measure(ROUTE);
  const socket = connection();
  socket.acceptsLocations = false;
  const start = { covered: 0, elapsed: 0 };
  renderHook(() => useScooter('o1', 'PICKUP', track, start));
  expect(socket.positions()).toHaveLength(1);
  // Less than a second later it is too early.
  await act(async () => FakeWorker.running.forEach((w) => w.onmessage!()));
  expect(socket.positions()).toHaveLength(1);
  socket.acceptsLocations = true;
  await rideFor(1);
  expect(socket.positions()).toHaveLength(2);
  // Accepted, and it stands still: no need to repeat it every second.
  await rideFor(1);
  expect(socket.positions()).toHaveLength(2);
});
