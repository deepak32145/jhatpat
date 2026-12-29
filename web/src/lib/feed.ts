import type { Order } from './types.ts';

export interface FeedEntry {
  text: string;
  /** Null: still to come. */
  at: string | null;
}

/** Everything that happened to an order in the order it happened, then what is still to come. */
export function feed(order: Order): FeedEntry[] {
  const { pickup, status } = order;
  const at = (s: Order['status']) => order.history.find((h) => h.status === s)?.at ?? null;
  const rider = order.rider?.name || 'Your rider';
  // In the usual order. The rider's part runs alongside the packing, so times decide between the two.
  const steps: FeedEntry[] = [
    { text: 'Order placed and sent to all riders', at: at('PLACED') },
    { text: pickup ? `${rider} accepted your order` : 'A rider accepts your order', at: pickup?.acceptedAt ?? null },
    { text: `${rider} sets off for the store`, at: pickup?.startedAt ?? null },
    { text: `${order.store.name} store starts packing`, at: at('PACKING') },
    { text: 'Your items are packed', at: at('READY') },
    { text: `${rider} reaches the store`, at: pickup?.arrivedAt ?? null },
    { text: `${rider} picks up your order and rides to you`, at: at('OUT_FOR_DELIVERY') },
    { text: 'Delivered', at: at('DELIVERED') },
  ];
  if (status === 'CANCELLED') steps.push({ text: 'Cancelled', at: at('CANCELLED') });
  const done = steps.filter((s) => s.at).sort((a, b) => Date.parse(a.at!) - Date.parse(b.at!));
  const over = status === 'CANCELLED' || status === 'DELIVERED';
  // A step that was skipped, such as the way to the store for a rider who was already there, will not come any more.
  const ahead = over ? [] : status === 'OUT_FOR_DELIVERY' ? steps.slice(-1) : steps.filter((s) => !s.at);
  return [...done, ...ahead];
}
