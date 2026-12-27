import { useEffect, useMemo, useRef, useState } from 'react';
import { useTrack } from '../lib/queries.ts';
import { useRiderLocation, type RiderLocation } from '../lib/realtime.ts';
import { pointAt, type Track } from '../lib/trip.ts';
import type { Order } from '../lib/types.ts';
import { Map, type Marker } from './Map.tsx';
import { TripProgress } from './TripProgress.tsx';

/** The customer's view of a delivery on its way. */
export function LiveTrip({ order }: { order: Order }) {
  const track = useTrack(order.id).data;
  const rider = useRiderLocation(order.id, true);
  const covered = useGlide(rider?.covered);
  const moving = covered !== null && track !== undefined;

  const markers = useMemo(() => {
    const { store, address } = order;
    const list: Marker[] = [{ id: 'home', lat: address.lat, lng: address.lng, icon: '🏠', label: 'Your address' }];
    if (!rider) list.push({ id: 'store', lat: store.lat, lng: store.lng, icon: '🏪', label: 'Store' });
    // On the route between two updates; without a route, wherever the rider last reported.
    else list.push({ id: 'rider', icon: 'scooter', label: 'Rider', ...rider, ...(moving ? pointAt(track, covered) : {}) });
    return list;
  }, [order, rider, track, covered, moving]);

  return (
    <div className="space-y-3">
      <Map label="Live delivery map" className="h-96" camera="overview" markers={markers} track={track} covered={covered ?? 0} />
      {!rider ? (
        <p className="font-semibold">Your rider has the order and is about to set off.</p>
      ) : (
        moving && <Progress track={track} covered={covered} rider={rider} />
      )}
    </div>
  );
}

function Progress({ track, covered, rider }: { track: Track; covered: number; rider: RiderLocation }) {
  const average = useAverage(rider);
  const speed = Math.round(rider.speed ?? 0);
  return (
    <>
      <TripProgress track={track} covered={covered} averageSpeed={average} arrivedText="Your rider is here" />
      <p className="text-sm text-muted" data-testid="rider-speed">
        {speed > 0 ? `Riding at ${speed} km/h` : 'Stopped'}
      </p>
    </>
  );
}

/** Updates come once a second. This moves evenly from one to the next, so the scooter glides instead of jumping. */
function useGlide(target: number | undefined): number | null {
  const [shown, setShown] = useState<number | null>(null);
  const current = useRef<number | null>(null);
  useEffect(() => {
    if (target === undefined) return;
    const from = current.current ?? target;
    const start = performance.now();
    let frame = 0;
    const move = () => {
      const t = Math.min((performance.now() - start) / 1100, 1);
      current.current = from + (target - from) * t;
      setShown(current.current);
      if (t < 1) frame = requestAnimationFrame(move);
    };
    frame = requestAnimationFrame(move);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

/** A slow-moving average, so the arrival time does not change with every touch of the brake. */
function useAverage(rider: RiderLocation): number {
  const [state, setState] = useState({ at: rider.at, average: 25 });
  if (state.at !== rider.at) {
    setState({ at: rider.at, average: state.average + ((rider.speed ?? 0) - state.average) * 0.08 });
  }
  return state.average;
}
