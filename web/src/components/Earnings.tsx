import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { dayAndTime, rupees } from '../lib/format.ts';
import { periodQuery, type Period } from '../lib/period.ts';
import { distanceText } from '../lib/trip.ts';
import type { EarningsTotal, RiderDelivery, RiderEarnings } from '../lib/types.ts';
import { LoadFailed, Loading } from './Feedback.tsx';

// Both keys are under 'rider', so that they are read again whenever one of the rider's orders changes.
export const useEarnings = (period: Period) =>
  useQuery({
    queryKey: ['rider', 'earnings', period.from, period.to],
    queryFn: () => api<RiderEarnings>(`/commerce/rider/earnings?${periodQuery(period)}`),
    placeholderData: keepPreviousData,
  });

const useDeliveries = (period: Period) =>
  useInfiniteQuery({
    queryKey: ['rider', 'deliveries', period.from, period.to],
    queryFn: ({ pageParam }) =>
      api<{ deliveries: RiderDelivery[]; hasMore: boolean }>(`/commerce/rider/deliveries?page=${pageParam}${periodQuery(period)}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length : undefined),
    placeholderData: keepPreviousData,
  });

export function EarnedTile({ label, total }: { label: string; total: EarningsTotal }) {
  return (
    <div className="panel" data-testid="earned">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl font-extrabold tabular-nums">{rupees(total.amount)}</p>
      <p className="text-sm text-muted tabular-nums">
        {total.deliveries} {total.deliveries === 1 ? 'delivery' : 'deliveries'} · {distanceText(total.meters)}
      </p>
    </div>
  );
}

/** With `limit`, only the latest few. */
export function DeliveryList({ period, limit }: { period: Period; limit?: number }) {
  const query = useDeliveries(period);
  if (query.isError && !query.data) return <LoadFailed error={query.error} retry={() => void query.refetch()} />;
  if (!query.data) return <Loading />;
  const deliveries = query.data.pages.flatMap((p) => p.deliveries).slice(0, limit);
  return (
    <section className="panel" aria-labelledby="delivered">
      <h2 id="delivered" className="text-lg font-bold">
        {limit ? 'Latest deliveries' : 'Delivered orders'}
      </h2>
      {deliveries.length === 0 ? (
        <p className="mt-2 text-muted">
          {period.name === 'all' ? 'Your finished deliveries appear here.' : 'No deliveries in this period.'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {deliveries.map((d) => (
            <li key={d.id} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="font-medium">
                  {d.storeName} → {d.area}
                </p>
                <p className="text-sm text-muted">
                  {d.number} · {dayAndTime(d.at)}
                </p>
              </div>
              <div className="text-right whitespace-nowrap tabular-nums">
                <p className="font-bold">{rupees(d.amount)}</p>
                <p className="text-sm text-muted">{distanceText(d.meters)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!limit && query.hasNextPage && (
        <button
          type="button"
          className="btn-quiet mt-2 w-full"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </button>
      )}
    </section>
  );
}
