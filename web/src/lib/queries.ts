import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './api.ts';
import { useCart } from './cart.ts';
import { useLocation } from './location.ts';
import { measure, type RouteData } from './trip.ts';
import type { Category, Quote } from './types.ts';

export const useCategories = () =>
  useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/commerce/categories'), staleTime: 300_000 });

/** The way to the customer. It never changes once the order has one. */
export function useTrack(orderId: string) {
  return useQuery({
    queryKey: ['route', orderId],
    queryFn: async () => measure(await api<RouteData>(`/commerce/orders/${orderId}/route`)),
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
