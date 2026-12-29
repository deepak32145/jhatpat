import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { DeliveryList, EarnedTile, useEarnings } from '../components/Earnings.tsx';
import { ErrorText, LoadFailed, Loading } from '../components/Feedback.tsx';
import { Map, type Marker } from '../components/Map.tsx';
import { PlacePicker, type Picked } from '../components/PlacePicker.tsx';
import { ScooterTrip } from '../components/ScooterTrip.tsx';
import { TripProgress } from '../components/TripProgress.tsx';
import { api } from '../lib/api.ts';
import { rupees } from '../lib/format.ts';
import { currentPosition } from '../lib/location.ts';
import { periodOf } from '../lib/period.ts';
import { BOARD, useBoard, useTrack } from '../lib/queries.ts';
import { useRiderLocation, useShareGps } from '../lib/realtime.ts';
import { distanceText, legKey, legOf } from '../lib/trip.ts';
import type { Offer, Order, RiderBoard } from '../lib/types.ts';

export default function RiderPage() {
  const queryClient = useQueryClient();
  const board = useBoard();
  const claim = useMutation({
    mutationFn: (id: string) => api(`/commerce/rider/orders/${id}/claim`, { method: 'POST' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['rider'] }),
  });

  if (board.isError && !board.data) return <LoadFailed error={board.error} retry={() => void board.refetch()} />;
  if (!board.data) return <Loading />;
  const { active, offers, cancelled, demoRide } = board.data;
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold">{active ? 'Your delivery' : 'New orders'}</h1>
      {cancelled && (
        <p role="alert" className="rounded-xl bg-alert-tint px-3 py-2 text-alert">
          Order {cancelled} was cancelled. You do not need to go there any more.
        </p>
      )}
      {!active && (
        <p role="status" className="sr-only">
          {offers.length === 1 ? '1 order is' : `${offers.length} orders are`} waiting for a rider.
        </p>
      )}
      <ErrorText error={claim.error} />
      {active ? (
        <ActiveDelivery key={active.id} order={active} demoRide={demoRide} />
      ) : offers.length === 0 ? (
        <p className="panel text-muted">No orders right now. A new one appears here the moment it is placed.</p>
      ) : (
        offers.map((o) => <OfferCard key={o.id} offer={o} busy={claim.isPending} onAccept={() => claim.mutate(o.id)} />)
      )}
      <Earnings />
    </div>
  );
}

const PACKING: Partial<Record<Order['status'], string>> = {
  PLACED: 'Not packed yet',
  PACKING: 'Being packed',
  READY: 'Packed',
};

function OfferCard({ offer: o, busy, onAccept }: { offer: Offer; busy: boolean; onAccept(): void }) {
  return (
    <article className="panel flex items-center justify-between gap-4">
      <div>
        <h2 className="font-bold">
          {o.storeName} store → {o.area}
        </h2>
        <p className="text-sm">
          About {distanceText(o.meters)} and {rupees(o.pay)}, plus your way to the store
        </p>
        <p className="text-sm text-muted">
          {PACKING[o.status]} · {o.itemCount} {o.itemCount === 1 ? 'item' : 'items'} ·{' '}
          {o.paymentMethod === 'COD' ? `collect ${rupees(o.total)}` : 'already paid'} · {o.number}
        </p>
      </div>
      <button type="button" className="btn" disabled={busy} onClick={onAccept}>
        Accept
      </button>
    </article>
  );
}

const EVER = periodOf('all');

function Earnings() {
  const earnings = useEarnings(EVER);
  if (earnings.isError && !earnings.data) return <LoadFailed error={earnings.error} retry={() => void earnings.refetch()} />;
  if (!earnings.data) return <Loading />;
  return (
    <>
      <div className="flex items-center justify-between gap-3 pt-2">
        <h2 className="text-xl font-bold">Your earnings</h2>
        <Link to="/rider/earnings" className="btn-quiet">
          See all earnings
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <EarnedTile label="Today" total={earnings.data.today} />
        <EarnedTile label="All time" total={earnings.data.ever} />
      </div>
      <DeliveryList period={EVER} limit={5} />
    </>
  );
}

function ActiveDelivery({ order, demoRide }: { order: Order; demoRide: boolean }) {
  const { address, customer } = order;
  const step = order.status === 'OUT_FOR_DELIVERY' ? 2 : order.pickup?.arrivedAt ? 1 : 0;
  return (
    <article className="panel space-y-4">
      <h2 className="text-xl font-bold">Order {order.number}</h2>
      <ol className="grid grid-cols-3 gap-2 text-sm">
        {['Go to the store', 'Pick up', 'Deliver'].map((text, i) => (
          <li
            key={text}
            aria-current={i === step ? 'step' : undefined}
            className={`border-t-4 pt-1 ${i < step ? 'border-leaf text-leaf' : i === step ? 'border-beet font-bold text-beet' : 'border-line text-muted'}`}
          >
            {text}
          </li>
        ))}
      </ol>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted">From</dt>
        <dd className={step < 2 ? 'font-semibold' : ''}>{order.store.name} store</dd>
        <dt className="text-muted">To</dt>
        <dd className={step === 2 ? 'font-semibold' : ''}>
          {[customer.name, address.line1, address.line2, address.landmark].filter(Boolean).join(', ')}
        </dd>
      </dl>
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
      {step < 2 && <GiveBack order={order} />}
    </article>
  );
}

function GiveBack({ order }: { order: Order }) {
  const queryClient = useQueryClient();
  const release = useMutation({
    mutationFn: () => api(`/commerce/rider/orders/${order.id}/release`, { method: 'POST' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['rider'] }),
  });
  return (
    <>
      <ErrorText error={release.error} />
      <button
        type="button"
        className="btn-quiet w-full"
        disabled={release.isPending}
        onClick={() => window.confirm('Give this order back, so that another rider can take it?') && release.mutate()}
      >
        Give this order back
      </button>
    </>
  );
}

/** A step of the active order. The answer is the changed order, which goes straight onto the screen. */
function useStep<T = void>(order: Order, request: (input: T) => { path: string; method?: string; body?: unknown }) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: T) => {
      const { path, ...options } = request(input);
      return api<Order>(`/commerce/rider/orders/${order.id}/${path}`, { method: 'POST', ...options });
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<RiderBoard>(BOARD, (board) => board && { ...board, active: updated });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: BOARD }),
  });
}

const useTripStart = (order: Order) =>
  useStep<Picked>(order, ({ lat, lng }) => ({ path: 'trip-start', method: 'PUT', body: { lat, lng } }));

function AtStoreButton({ order, quiet = false, text }: { order: Order; quiet?: boolean; text: string }) {
  const arrive = useStep(order, () => ({ path: 'at-store' }));
  return (
    <>
      <ErrorText error={arrive.error} />
      <button type="button" className={`${quiet ? 'btn-quiet' : 'btn'} w-full`} disabled={arrive.isPending} onClick={() => arrive.mutate()}>
        {text}
      </button>
    </>
  );
}

function PickUp({ order, onPickedUp }: { order: Order; onPickedUp?(updated: Order): void }) {
  const pickUp = useStep(order, () => ({ path: 'pickup' }));
  const ready = order.status === 'READY';
  return (
    <div className="space-y-3">
      <p role="status" className={`rounded-xl px-4 py-3 font-semibold ${ready ? 'bg-leaf-tint text-leaf' : 'bg-ground'}`}>
        {ready
          ? 'The order is packed. Check the items below and take the bag.'
          : order.status === 'PACKING'
            ? 'The store is packing the order. This changes by itself when it is ready.'
            : 'The store has not started packing yet. This changes by itself when it does.'}
      </p>
      <ErrorText error={pickUp.error} />
      <button
        type="button"
        className="btn w-full"
        disabled={!ready || pickUp.isPending}
        onClick={() => pickUp.mutate(undefined, { onSuccess: onPickedUp })}
      >
        I have picked up the order
      </button>
    </div>
  );
}

function DemoRide({ order }: { order: Order }) {
  const track = useTrack(order);
  // After a reload the ride carries on from where it was.
  const last = useRiderLocation(order);
  // Tied to one route, so that the ride waits until the page has the route that belongs to it.
  const [ride, setRide] = useState<{ covered: number; elapsed: number; route: string } | null>(null);
  const setOff = useTripStart(order);
  const rideFromStart = (updated: Order) => setRide({ covered: 0, elapsed: 0, route: legKey(updated) });

  const route = legKey(order);
  const toStore = legOf(order) === 'PICKUP';
  if (toStore && order.pickup?.arrivedAt) return <PickUp order={order} onPickedUp={rideFromStart} />;
  if (track.isError) return <LoadFailed error={track.error} retry={() => void track.refetch()} />;
  if (track.isLoading) return <Loading />;
  if (track.data && ride?.route === route) {
    return (
      <ScooterTrip
        key={route}
        order={order}
        track={track.data}
        start={ride}
        onArrival={toStore ? <AtStoreButton order={order} text="I am at the store" /> : <DeliverForm order={order} />}
      />
    );
  }
  const covered = last?.covered ?? 0;
  const carryOn = track.data && (
    <button
      type="button"
      className="btn w-full"
      onClick={() => setRide({ covered, elapsed: last?.elapsed ?? 0, route })}
    >
      {covered > 0 ? 'Continue trip' : 'Start trip'} to the {toStore ? 'store' : 'customer'} · {distanceText(track.data.total - covered)}
    </button>
  );
  if (!toStore) return carryOn;
  return (
    <TripStart
      order={order}
      carryOn={carryOn}
      busy={setOff.isPending}
      error={setOff.error}
      onSetOff={(from) => setOff.mutate(from, { onSuccess: rideFromStart })}
    />
  );
}

interface TripStartProps {
  order: Order;
  /** Leads back to a ride that a reload interrupted. */
  carryOn: ReactNode;
  busy: boolean;
  error: Error | null;
  onSetOff(from: Picked): void;
}

function TripStart({ order, carryOn, busy, error, onSetOff }: TripStartProps) {
  const [from, setFrom] = useState<Picked | null>(null);
  const detect = useMutation({ mutationFn: currentPosition, onSuccess: setFrom });
  const others = useMemo<Marker[]>(
    () => [
      { id: 'home', lat: order.address.lat, lng: order.address.lng, icon: '🏠', label: 'Customer' },
      { id: 'store', lat: order.store.lat, lng: order.store.lng, icon: '🏪', label: order.store.name },
    ],
    [order],
  );
  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-bold">Where are you now?</h3>
        <p className="text-sm text-muted">
          Search or tap the map to ride to the {order.store.name} store from there. You drive a scooter on the map, and
          the customer watches.
        </p>
      </div>
      <PlacePicker
        mapLabel="Map for choosing where you start"
        value={from}
        onChange={setFrom}
        pin={{ icon: '🛵', label: 'You' }}
        others={others}
      />
      <button type="button" className="btn-quiet w-full" disabled={detect.isPending} onClick={() => detect.mutate()}>
        {detect.isPending ? 'Finding you…' : 'Use my current location'}
      </button>
      <ErrorText error={detect.error ?? error} />
      {from ? (
        <>
          <button type="button" className="btn w-full" disabled={busy} onClick={() => onSetOff(from)}>
            {busy ? 'Finding the way…' : `Start trip from ${from.name ?? 'the pin'}`}
          </button>
          <button type="button" className="btn-quiet w-full" disabled={busy} onClick={() => setFrom(null)}>
            Clear the pin
          </button>
        </>
      ) : (
        <>
          {carryOn}
          <AtStoreButton order={order} quiet text="I am already at the store" />
        </>
      )}
    </div>
  );
}

function RealRide({ order }: { order: Order }) {
  const track = useTrack(order).data;
  const { position, problem } = useShareGps(order, track);
  const { address, customer, store } = order;
  const toStore = legOf(order) === 'PICKUP';
  const atStore = toStore && Boolean(order.pickup?.arrivedAt);
  const target = toStore ? store : address;
  const markers = useMemo(() => {
    const list: Marker[] = [
      toStore
        ? { id: 'store', lat: store.lat, lng: store.lng, icon: '🏪', label: store.name }
        : { id: 'home', lat: address.lat, lng: address.lng, icon: '🏠', label: 'Customer' },
    ];
    if (position) list.push({ id: 'rider', icon: 'scooter', label: 'You', ...position });
    return list;
  }, [toStore, store, address, position]);

  // The way to the store begins at the phone's first position.
  const { mutate: setOff, isIdle } = useTripStart(order);
  const unknownStart = toStore && !atStore && !order.tripStart;
  useEffect(() => {
    if (unknownStart && position && isIdle) setOff(position);
  }, [unknownStart, position, isIdle, setOff]);
  return (
    <>
      {problem && (
        <p role="alert" className="rounded-xl bg-alert-tint px-3 py-2 text-sm text-alert">
          {problem}
        </p>
      )}
      <Map label="Navigation map" className="h-80" camera="follow" markers={markers} track={track} covered={position?.covered ?? 0} />
      {track && position?.covered !== undefined && (
        <TripProgress track={track} covered={position.covered} averageSpeed={position.speed ?? 25} arrivedText={toStore ? 'At the store' : "At the customer's door"} />
      )}
      <div className="grid grid-cols-2 gap-2">
        <a
          className="btn-quiet"
          target="_blank"
          rel="noreferrer"
          href={`https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}`}
        >
          Directions
        </a>
        <a className="btn-quiet" href={`tel:${customer.phone}`}>
          Call the customer
        </a>
      </div>
      {!toStore ? <DeliverForm order={order} /> : atStore ? <PickUp order={order} /> : <AtStoreButton order={order} text="I am at the store" />}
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
