import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './api.ts';
import { useCart } from './cart.ts';
import { useLocation } from './location.ts';
import { legKey, legOf, measure, type RouteData } from './trip.ts';
import type { Category, Order, Quote, RiderBoard } from './types.ts';

export const useCategories = () =>
  useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/commerce/categories'), staleTime: 300_000 });

export const BOARD = ['rider', 'board'];

/** A rider's work: the current order, or the ones waiting for a rider. */
export const useBoard = (enabled = true) =>
  useQuery({
    queryKey: BOARD,
    queryFn: () => api<RiderBoard>('/commerce/rider/board'),
    refetchInterval: 15_000,
    enabled,
  });

/** The way to the store or to the customer, whichever is current. Without data until the rider sets off. */
export function useTrack(order: Order) {
  const leg = legOf(order);
  return useQuery({
    queryKey: ['route', order.id, legKey(order)],
    queryFn: async () => measure(await api<RouteData>(`/commerce/orders/${order.id}/route?leg=${leg}`)),
    enabled: leg === 'DELIVERY' || order.tripStart !== null,
    staleTime: Infinity,
  });
}

export function useQuote() {
  const storeId = useLocation((s) => s.store?.id);
  const quantities = useCart((s) => s.quantities);
  const coupon = useCart((s) => s.coupon);
  const items = Object.entries(quantities).map(([productId, quantity]) => ({ productId, quantity }));
  const cart = { storeId, items, couponCode: coupon || null };
  const query = useQuery({
    queryKey: ['quote', cart],
    queryFn: () => api<Quote>('/commerce/quotes', { method: 'POST', body: cart }),
    enabled: Boolean(storeId) && items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  return { ...query, cart, empty: items.length === 0 };
}
