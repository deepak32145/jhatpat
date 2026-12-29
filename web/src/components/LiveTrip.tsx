import { useEffect, useMemo, useRef, useState } from 'react';
import { riderText } from '../lib/format.ts';
import { useTrack } from '../lib/queries.ts';
import { useRiderLocation, type RiderLocation } from '../lib/realtime.ts';
import { legKey, legOf, pointAt, type Track } from '../lib/trip.ts';
import type { Order } from '../lib/types.ts';
import { Map, type Marker } from './Map.tsx';
import { TripProgress } from './TripProgress.tsx';

/** The customer's view of an order from the moment it is placed: the rider's way to the store, and then to the door. */
export function LiveTrip({ order }: { order: Order }) {
  const track = useTrack(order).data;
  const rider = useRiderLocation(order);
  const toStore = legOf(order) === 'PICKUP';
  const covered = useGlide(rider?.covered, legKey(order));
  const moving = covered !== null && track !== undefined;

  const markers = useMemo(() => {
    const { store, address } = order;
    const list: Marker[] = [{ id: 'home', lat: address.lat, lng: address.lng, icon: '🏠', label: 'Your address' }];
    if (toStore || !rider) list.push({ id: 'store', lat: store.lat, lng: store.lng, icon: '🏪', label: `${store.name} store` });
    // On the route between two updates; without a route, wherever the rider last reported.
    if (rider) list.push({ id: 'rider', icon: 'scooter', label: 'Rider', ...rider, ...(moving ? pointAt(track, covered) : {}) });
    return list;
  }, [order, toStore, rider, track, covered, moving]);

  const riding = rider && moving && !(toStore && order.pickup?.arrivedAt);
  return (
    <div className="space-y-3">
      <Map label="Live delivery map" className="h-96" camera="overview" markers={markers} track={track} covered={covered ?? 0} />
      {(toStore || !riding) && (
        <p className="font-semibold" data-testid="rider-text">
          {toStore ? riderText(order) : 'Your rider has the order and is about to set off.'}
        </p>
      )}
      {riding && <Progress key={legKey(order)} toStore={toStore} track={track} covered={covered} rider={rider} />}
    </div>
  );
}

function Progress({ toStore, track, covered, rider }: { toStore: boolean; track: Track; covered: number; rider: RiderLocation }) {
  const average = useAverage(rider);
  const speed = Math.round(rider.speed ?? 0);
  return (
    <>
      <TripProgress
        track={track}
        covered={covered}
        averageSpeed={average}
        elapsed={rider.elapsed}
        pace={rider.pace}
        away={toStore ? 'from the store' : 'away'}
        arrivedText={toStore ? 'Your rider is at the store' : 'Your rider is here'}
      />
      <p className="text-sm text-muted" data-testid="rider-speed">
        {speed > 0 ? `Riding at ${speed} km/h` : 'Stopped'}
      </p>
    </>
  );
}

/** Updates come once a second. This moves evenly from one to the next, so the scooter glides instead of jumping. */
function useGlide(target: number | undefined, route: string): number | null {
  const [shown, setShown] = useState<{ route: string; covered: number } | null>(null);
  const current = useRef<{ route: string; covered: number } | null>(null);
  useEffect(() => {
    if (target === undefined) return;
    // A new route starts afresh instead of gliding back along the old one.
    const from = current.current?.route === route ? current.current.covered : target;
    const start = performance.now();
    let frame = 0;
    const move = () => {
      const t = Math.min((performance.now() - start) / 1100, 1);
      current.current = { route, covered: from + (target - from) * t };
      setShown(current.current);
      if (t < 1) frame = requestAnimationFrame(move);
    };
    frame = requestAnimationFrame(move);
    return () => cancelAnimationFrame(frame);
  }, [target, route]);
  return shown?.route === route ? shown.covered : null;
}

/** A slow-moving average, so the arrival time does not change with every touch of the brake. */
function useAverage(rider: RiderLocation): number {
  const [state, setState] = useState({ at: rider.at, average: 25 });
  if (state.at !== rider.at) {
    setState({ at: rider.at, average: state.average + ((rider.speed ?? 0) - state.average) * 0.08 });
  }
  return state.average;
}
