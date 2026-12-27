import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ErrorText, LoadFailed, Loading } from '../components/Feedback.tsx';
import { Map, type Marker } from '../components/Map.tsx';
import { ScooterTrip } from '../components/ScooterTrip.tsx';
import { TripProgress } from '../components/TripProgress.tsx';
import { api } from '../lib/api.ts';
import { rupees } from '../lib/format.ts';
import { useTrack } from '../lib/queries.ts';
import { useRiderLocation, useShareGps } from '../lib/realtime.ts';
import { distanceText } from '../lib/trip.ts';
import type { Offer, Order } from '../lib/types.ts';

export default function RiderPage() {
  const queryClient = useQueryClient();
  const board = useQuery({
    queryKey: ['rider'],
    queryFn: () => api<{ active: Order | null; offers: Offer[]; demoRide: boolean }>('/commerce/rider/board'),
    refetchInterval: 15_000,
  });
  const claim = useMutation({
    mutationFn: (id: string) => api(`/commerce/rider/orders/${id}/claim`, { method: 'POST' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['rider'] }),
  });

  if (board.isError && !board.data) return <LoadFailed error={board.error} retry={() => void board.refetch()} />;
  if (!board.data) return <Loading />;
  const { active, offers, demoRide } = board.data;
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold">{active ? 'Your delivery' : 'Ready for pickup'}</h1>
      <ErrorText error={claim.error} />
      {active ? (
        <ActiveDelivery key={active.id} order={active} demoRide={demoRide} />
      ) : offers.length === 0 ? (
        <p className="panel text-muted">Nothing is waiting. New orders appear here by themselves.</p>
      ) : (
        offers.map((o) => (
          <article key={o.id} className="panel flex items-center justify-between gap-4">
            <div>
              <h2 className="font-bold">
                {o.storeName} → {o.area}
              </h2>
              <p className="text-sm text-muted">
                {o.number} · {o.itemCount} {o.itemCount === 1 ? 'item' : 'items'}
              </p>
              <p className="text-sm">{o.paymentMethod === 'COD' ? `Collect ${rupees(o.total)}` : 'Already paid'}</p>
            </div>
            <button type="button" className="btn" disabled={claim.isPending} onClick={() => claim.mutate(o.id)}>
              Accept
            </button>
          </article>
        ))
      )}
    </div>
  );
}

function ActiveDelivery({ order, demoRide }: { order: Order; demoRide: boolean }) {
  const { address, customer } = order;
  return (
    <article className="panel space-y-4">
      <div>
        <h2 className="text-xl font-bold">Order {order.number}</h2>
        <p>
          {[customer.name, address.line1, address.line2, address.landmark].filter(Boolean).join(', ')}
        </p>
      </div>
      {demoRide ? <DemoRide order={order} /> : <RealRide order={order} />}
      <ul className="border-t border-line pt-4 text-sm">
        {order.items.map((l) => (
          <li key={l.productId}>
            <b className="tabular-nums">{l.quantity} ×</b> {l.name}, {l.unit}
          </li>
        ))}
      </ul>
      <p className="rounded-xl bg-ground px-4 py-3 font-semibold">
        {order.paymentMethod === 'COD' ? `Collect ${rupees(order.bill.total)} in cash` : 'Already paid. Collect nothing.'}
      </p>
    </article>
  );
}

function DemoRide({ order }: { order: Order }) {
  const track = useTrack(order.id);
  // After a reload the ride carries on from where it was.
  const last = useRiderLocation(order.id, true);
  const [startAt, setStartAt] = useState<number | null>(null);

  if (track.isError) return <LoadFailed error={track.error} retry={() => void track.refetch()} />;
  if (!track.data) return <Loading />;
  if (startAt !== null) {
    return <ScooterTrip order={order} track={track.data} startAt={startAt} onArrival={<DeliverForm order={order} />} />;
  }
  const covered = last?.covered ?? 0;
  return (
    <div className="space-y-3">
      <p>
        {distanceText(track.data.total - covered)} to the customer. You drive a scooter on the map, and the customer watches
        you come closer.
      </p>
      <button type="button" className="btn w-full" onClick={() => setStartAt(covered)}>
        {covered > 0 ? 'Continue trip' : 'Start trip'}
      </button>
    </div>
  );
}

function RealRide({ order }: { order: Order }) {
  const track = useTrack(order.id).data;
  const { position, problem } = useShareGps(order.id, track);
  const { address, customer } = order;
  const markers = useMemo(() => {
    const list: Marker[] = [{ id: 'home', lat: address.lat, lng: address.lng, icon: '🏠', label: 'Customer' }];
    if (position) list.push({ id: 'rider', icon: 'scooter', label: 'You', ...position });
    return list;
  }, [address, position]);
  return (
    <>
      {problem && (
        <p role="alert" className="rounded-xl bg-alert-tint px-3 py-2 text-sm text-alert">
          {problem}
        </p>
      )}
      <Map label="Navigation map" className="h-80" camera="follow" markers={markers} track={track} covered={position?.covered ?? 0} />
      {track && position?.covered !== undefined && (
        <TripProgress track={track} covered={position.covered} averageSpeed={position.speed ?? 25} arrivedText="At the customer's door" />
      )}
      <div className="grid grid-cols-2 gap-2">
        <a
          className="btn-quiet"
          target="_blank"
          rel="noreferrer"
          href={`https://www.google.com/maps/dir/?api=1&destination=${address.lat},${address.lng}`}
        >
          Directions
        </a>
        <a className="btn-quiet" href={`tel:${customer.phone}`}>
          Call
        </a>
      </div>
      <DeliverForm order={order} />
    </>
  );
}

function DeliverForm({ order }: { order: Order }) {
  const queryClient = useQueryClient();
  const deliver = useMutation({
    mutationFn: (code: string) => api(`/commerce/rider/orders/${order.id}/deliver`, { method: 'POST', body: { code } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['rider'] }),
  });
  return (
    <form
      className="space-y-3 border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        deliver.mutate(String(new FormData(e.currentTarget).get('code')));
      }}
    >
      <label className="block space-y-1">
        <span className="font-medium">Customer's delivery code</span>
        <span className="block text-sm text-muted">The customer sees it on the page for order {order.number}.</span>
        <input
          name="code"
          className="field text-center text-2xl tracking-[0.4em]"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{4}"
          maxLength={4}
          title="4 digits"
          required
        />
      </label>
      <ErrorText error={deliver.error} />
      <button className="btn w-full" disabled={deliver.isPending}>
        Complete delivery
      </button>
    </form>
  );
}
