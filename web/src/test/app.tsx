import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { App } from '../App.tsx';
import { useAuth } from '../lib/auth.ts';
import { useCart } from '../lib/cart.ts';
import { useLocation as usePlace } from '../lib/location.ts';
import type { Role, User } from '../lib/types.ts';
import { HOME, STORES, user } from './data.ts';

/** An access token that is good until `seconds` from now. */
export const token = (seconds = 900) => `x.${btoa(JSON.stringify({ exp: Date.now() / 1000 + seconds }))}.x`;

export function signIn(role: Role = 'CUSTOMER', over: Partial<User> = {}) {
  useAuth.getState().signedIn(token(), user(role, over));
}
/** As after choosing a location and a store. */
export function atStore() {
  usePlace.setState({ place: { label: 'Home', lat: HOME.lat, lng: HOME.lng }, store: STORES[0]!, etaMinutes: 8 });
}
export const fillCart = (quantities: Record<string, number> = { milk: 2 }) => useCart.setState({ quantities });

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{pathname + search}</output>;
}

/** Opens the whole app at an address, as in the browser's address bar. */
export function open(path: string, state?: unknown) {
  const [pathname, search = ''] = path.split('?');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[{ pathname, search: search && `?${search}`, state }]}>
        <App />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, queryClient, act: userEvent.setup() };
}
