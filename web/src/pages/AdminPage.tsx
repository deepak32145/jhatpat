import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorText, LoadFailed, Loading } from '../components/Feedback.tsx';
import { api } from '../lib/api.ts';
import { clock, dayAndTime, riderText, rupees, statusText } from '../lib/format.ts';
import type { Order, OrderStatus, Store } from '../lib/types.ts';
import { Inventory } from './Inventory.tsx';

const LANES: { status: OrderStatus; title: string; next?: { to: OrderStatus; label: string; confirm?: string } }[] = [
  { status: 'PLACED', title: 'New', next: { to: 'PACKING', label: 'Start packing' } },
  { status: 'PACKING', title: 'Packing', next: { to: 'READY', label: 'Mark packed' } },
  { status: 'READY', title: 'Packed' },
  {
    status: 'OUT_FOR_DELIVERY',
    title: 'On the way',
    next: { to: 'DELIVERED', label: 'Mark delivered', confirm: 'Complete this order without the delivery code?' },
  },
];
const TABS = { live: 'Active orders', done: 'Finished orders', stock: 'Products and stock' };

export default function AdminPage() {
  const [tab, setTab] = useState<keyof typeof TABS>('live');
  // In the address, so that a reload or a bookmark stays with the same store.
  const [params, setParams] = useSearchParams();
  const stores = useQuery({ queryKey: ['stores'], queryFn: () => api<Store[]>('/commerce/stores') });

  if (stores.isError) return <LoadFailed error={stores.error} retry={() => void stores.refetch()} />;
  if (!stores.data) return <Loading />;
  const chosen = stores.data.find((s) => s.id === params.get('store'))?.id;
  const first = stores.data[0]?.id;
  if (!first) return <p className="panel">Add a store to the database first.</p>;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-2xl font-bold">Store</h1>
        <select aria-label="Store" className="field w-auto!" value={tab === 'stock' ? (chosen ?? first) : (chosen ?? '')}
          onChange={(e) => setParams(e.target.value ? { store: e.target.value } : {}, { replace: true })}
        >
          {/* Prices and stock belong to one store, so there is nothing to show for all of them together. */}
          {tab !== 'stock' && <option value="">All stores</option>}
          {stores.data.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}, {s.city}
            </option>
          ))}
        </select>
        <Today />
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-line">
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={t === tab}
            onClick={() => setTab(t)}
            className={`min-h-11 border-b-2 px-3 font-semibold whitespace-nowrap ${t === tab ? 'border-beet text-beet' : 'border-transparent text-muted'}`}
          >
            {TABS[t]}
          </button>
        ))}
      </div>
      {tab === 'live' && <Board storeId={chosen} />}
      {tab === 'done' && <Finished storeId={chosen} />}
      {tab === 'stock' && <Inventory key={chosen ?? first} storeId={chosen ?? first} />}
    </div>
  );
}

function Today() {
  const { data } = useQuery({
    queryKey: ['admin-summary'],
    queryFn: () => api<{ today: Record<OrderStatus, number>; deliveredValue: number }>('/commerce/admin/summary'),
    refetchInterval: 60_000,
  });
  if (!data) return null;
  return (
    <p className="text-muted">
      All stores today: <b className="text-ink">{data.today.DELIVERED}</b> delivered worth{' '}
      <b className="text-ink">{rupees(data.deliveredValue)}</b>, <b className="text-ink">{data.today.CANCELLED}</b> cancelled
    </p>
  );
}

/** Without a store, orders from all stores are listed. */
const useOrders = (storeId: string | undefined, status: string) =>
  useQuery({
    queryKey: ['admin-orders', storeId, status],
    queryFn: () => api<Order[]>(`/commerce/admin/orders?status=${status}${storeId ? `&storeId=${storeId}` : ''}`),
    refetchInterval: 15_000,
  });

function Board({ storeId }: { storeId: string | undefined }) {
  const queryClient = useQueryClient();
  const orders = useOrders(storeId, LANES.map((l) => l.status).join(','));
  const move = useMutation({
    mutationFn: (m: { id: string; status: OrderStatus }) =>
      api(`/commerce/admin/orders/${m.id}/status`, { method: 'POST', body: { status: m.status } }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin-orders'] }),
  });

  if (orders.isError && !orders.data) return <LoadFailed error={orders.error} retry={() => void orders.refetch()} />;
  if (!orders.data) return <Loading />;
  return (
    <div className="space-y-3">
      <ErrorText error={move.error} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {LANES.map((lane) => {
          const list = orders.data.filter((o) => o.status === lane.status);
          return (
            <section key={lane.status} aria-label={lane.title} className="space-y-3">
              <h2 className="font-bold">
                {lane.title} <span className="font-normal text-muted">{list.length}</span>
              </h2>
              {list.map((o) => (
                <article key={o.id} className="panel space-y-3">
                  <div className="flex justify-between gap-2">
                    <h3 className="font-bold">{o.number}</h3>
                    <span className="text-sm text-muted">due {clock(o.etaAt)}</span>
                  </div>
                  <p className="text-sm font-semibold">{o.store.name} store</p>
                  <ul className="text-sm">
                    {o.items.map((l) => (
                      <li key={l.productId}>
                        <b className="tabular-nums">{l.quantity} ×</b> {l.name}, {l.unit}
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm text-muted">
                    {rupees(o.bill.total)} · {o.paymentMethod === 'COD' ? 'cash' : 'paid online'}
                  </p>
                  <p className="text-sm">
                    {o.status === 'OUT_FOR_DELIVERY' ? `With ${o.rider?.name || o.rider?.phone}` : riderText(o)}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {lane.next && (
                      <button
                        type="button"
                        className={lane.next.confirm ? 'btn-quiet' : 'btn'}
                        disabled={move.isPending}
                        onClick={() => {
                          const { to, confirm } = lane.next!;
                          if (!confirm || window.confirm(confirm)) move.mutate({ id: o.id, status: to });
                        }}
                      >
                        {lane.next.label}
                      </button>
                    )}
                    {o.cancellable && (
                      <button
                        type="button"
                        className="btn-quiet"
                        disabled={move.isPending}
                        onClick={() =>
                          window.confirm(`Cancel order ${o.number}?`) && move.mutate({ id: o.id, status: 'CANCELLED' })
                        }
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Finished({ storeId }: { storeId: string | undefined }) {
  const orders = useOrders(storeId, 'DELIVERED,CANCELLED');
  if (orders.isError && !orders.data) return <LoadFailed error={orders.error} retry={() => void orders.refetch()} />;
  if (!orders.data) return <Loading />;
  if (orders.data.length === 0) return <p className="panel text-muted">No finished orders yet.</p>;
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full min-w-xl text-left">
        <thead className="text-sm text-muted">
          <tr>
            <th className="py-2 font-medium">Order</th>
            <th className="font-medium">Store</th>
            <th className="font-medium">Placed</th>
            <th className="font-medium">Status</th>
            <th className="font-medium">Payment</th>
            <th className="text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {orders.data.map((o) => (
            <tr key={o.id}>
              <td className="py-3 font-semibold">{o.number}</td>
              <td>{o.store.name}</td>
              <td>{dayAndTime(o.createdAt)}</td>
              <td>{statusText[o.status]}</td>
              <td>{o.paymentStatus.toLowerCase().replace('_', ' ')}</td>
              <td className="text-right tabular-nums">{rupees(o.bill.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

