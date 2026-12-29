import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { LoadFailed, Loading } from '../components/Feedback.tsx';
import { PeriodFilter } from '../components/PeriodFilter.tsx';
import { api } from '../lib/api.ts';
import { dayAndTime, rupees, statusText } from '../lib/format.ts';
import { periodQuery, usePeriod } from '../lib/period.ts';
import type { Order } from '../lib/types.ts';

export function OrdersPage() {
  const [period, setPeriod] = usePeriod('all');
  const [params, setParams] = useSearchParams();
  // Not 'q', which is the product search in the header.
  const search = params.get('item') ?? '';
  const [text, setText] = useState(search);

  useEffect(() => {
    if (text.trim() === search) return;
    const wait = setTimeout(
      () =>
        setParams(
          (now) => {
            if (text.trim()) now.set('item', text.trim());
            else now.delete('item');
            return now;
          },
          { replace: true },
        ),
      300,
    );
    return () => clearTimeout(wait);
  }, [text, search, setParams]);

  const orders = useInfiniteQuery({
    queryKey: ['orders', 'list', search, period.from, period.to],
    queryFn: ({ pageParam }) =>
      api<Order[]>(`/commerce/orders?page=${pageParam}&q=${encodeURIComponent(search)}${periodQuery(period)}`),
    initialPageParam: 0,
    getNextPageParam: (last, _all, page) => (last.length === 20 ? page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
  const list = orders.data?.pages.flat() ?? [];
  const filtered = search !== '' || period.name !== 'all';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold">Your orders</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={`block space-y-1 ${period.name === 'custom' ? 'sm:col-span-2' : ''}`}>
          <span className="text-sm font-medium">Search your orders</span>
          <input
            type="search"
            className="field"
            placeholder="Item name or order number"
            maxLength={80}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <PeriodFilter value={period} onChange={setPeriod} />
      </div>
      {orders.isError && !orders.data ? (
        <LoadFailed error={orders.error} retry={() => void orders.refetch()} />
      ) : orders.isPending ? (
        <Loading />
      ) : list.length === 0 ? (
        <div className="panel space-y-3 text-muted">
          <p role="status">{filtered ? 'No orders match this search.' : 'You have not ordered anything yet.'}</p>
          {filtered && (
            <button
              type="button"
              className="btn-quiet"
              onClick={() => {
                setText('');
                setParams({}, { replace: true });
              }}
            >
              Clear the filters
            </button>
          )}
        </div>
      ) : (
        <ul className={`space-y-3 ${orders.isPlaceholderData ? 'opacity-60' : ''}`}>
          {list.map((o) => (
            <li key={o.id}>
              <Link to={`/orders/${o.id}`} className="panel block space-y-2 hover:text-beet" data-testid="order">
                <span className="flex justify-between gap-4 font-bold">
                  <span>{statusText[o.status]}</span>
                  <span className="tabular-nums">{rupees(o.bill.total)}</span>
                </span>
                <span className="block">
                  {o.items.map((l) => `${l.quantity} × ${l.name}`).join(', ')}
                </span>
                <span className="block text-sm text-muted">
                  {o.number} · {dayAndTime(o.createdAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {orders.hasNextPage && (
        <button
          type="button"
          className="btn-quiet w-full"
          disabled={orders.isFetchingNextPage}
          onClick={() => void orders.fetchNextPage()}
        >
          {orders.isFetchingNextPage ? 'Loading…' : 'Show older orders'}
        </button>
      )}
    </div>
  );
}
