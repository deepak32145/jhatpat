import { useMemo, type ReactNode } from 'react';
import { TOP_SPEED, CRUISE_SPEED, useScooter } from '../lib/scooter.ts';
import { distanceText, hasArrived, legOf, nextStep, pointAt, type Track } from '../lib/trip.ts';
import type { Order } from '../lib/types.ts';
import { Map, type Marker } from './Map.tsx';
import { TripProgress } from './TripProgress.tsx';

interface Props {
  order: Order;
  track: Track;
  /** Where to carry on after a reload. */
  start: { covered: number; elapsed: number };
  /** Shown once the scooter reaches the store or the customer. */
  onArrival: ReactNode;
}

/** Demo stand-in for a real ride: the rider drives this scooter along the route. */
export function ScooterTrip({ order, track, start, onArrival }: Props) {
  const { covered, speed, averageSpeed, elapsed, controls, change } = useScooter(order.id, legOf(order), track, start);
  const toStore = legOf(order) === 'PICKUP';
  const arrived = hasArrived(track, covered);
  const step = nextStep(track, covered);

  const markers = useMemo<Marker[]>(
    () => [
      toStore
        ? { id: 'store', lat: order.store.lat, lng: order.store.lng, icon: '🏪', label: order.store.name }
        : { id: 'home', lat: order.address.lat, lng: order.address.lng, icon: '🏠', label: 'Customer' },
      { id: 'rider', icon: 'scooter', label: 'You', ...pointAt(track, covered) },
    ],
    [order, toStore, track, covered],
  );

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl">
        <p className="flex min-h-14 items-center justify-between gap-3 bg-ink px-4 py-2 text-lg font-bold text-white">
          <span>{arrived ? 'You have arrived' : (step?.text ?? `Continue to the ${toStore ? 'store' : 'customer'}`)}</span>
          {!arrived && step && <span className="whitespace-nowrap tabular-nums">{distanceText(step.inMeters)}</span>}
        </p>
        <Map label="Navigation map" className="h-64 rounded-none! sm:h-72" camera="follow" markers={markers} track={track} covered={covered} />
      </div>
      <TripProgress
        track={track}
        covered={covered}
        averageSpeed={averageSpeed}
        elapsed={elapsed}
        pace={controls.pace}
        arrivedText={toStore ? 'At the store' : "At the customer's door"}
      />
      {arrived && speed === 0 ? (
        onArrival
      ) : (
        <>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <Pedal label="Brake" held={controls.brake} hold={(brake) => change({ brake })} className="bg-alert" />
            <Speedometer speed={speed} />
            <Pedal label="Accelerate" held={controls.accelerate} hold={(accelerate) => change({ accelerate })} className="bg-leaf" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              aria-pressed={controls.cruise}
              onClick={() => change({ cruise: !controls.cruise })}
              className="btn-quiet aria-pressed:border-leaf aria-pressed:bg-leaf-tint aria-pressed:text-leaf"
            >
              Cruise at {CRUISE_SPEED}
            </button>
            <fieldset className="flex items-center gap-1">
              <legend className="sr-only">Demo time</legend>
              {[1, 3, 10].map((pace) => (
                <button
                  key={pace}
                  type="button"
                  aria-pressed={controls.pace === pace}
                  aria-label={pace === 1 ? 'Real time' : `${pace} times faster`}
                  onClick={() => change({ pace })}
                  className="btn-quiet px-3! aria-pressed:border-beet aria-pressed:bg-beet-tint aria-pressed:text-beet"
                >
                  {pace}×
                </button>
              ))}
            </fieldset>
          </div>
          <p className="text-sm text-muted">
            Hold the pedals, or use the ↑ and ↓ keys. Cruise keeps riding while you look at the customer's screen. 3× and
            10× make time pass faster on long trips. Drag the map to look around.
          </p>
        </>
      )}
    </div>
  );
}

function Pedal(props: { label: string; held: boolean; hold(down: boolean): void; className: string }) {
  const { label, held, hold, className } = props;
  return (
    <button
      type="button"
      aria-pressed={held}
      onPointerDown={(e) => {
        // Keeps the pedal down when a finger slides off it.
        e.currentTarget.setPointerCapture(e.pointerId);
        hold(true);
      }}
      onPointerUp={() => hold(false)}
      onPointerCancel={() => hold(false)}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && hold(true)}
      onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && hold(false)}
      onContextMenu={(e) => e.preventDefault()}
      className={`h-20 touch-none rounded-2xl font-bold text-white transition-transform select-none ${className} ${held ? 'scale-95 brightness-90' : ''}`}
    >
      {label}
    </button>
  );
}

const ARC = 'M 14 62 A 40 40 0 1 1 86 62';

function Speedometer({ speed }: { speed: number }) {
  return (
    <div className="relative w-32">
      <svg viewBox="0 0 100 72" aria-hidden className="w-full">
        <path d={ARC} fill="none" stroke="var(--color-line)" strokeWidth="8" strokeLinecap="round" pathLength={100} />
        <path
          d={ARC}
          fill="none"
          stroke="var(--color-beet)"
          strokeWidth="8"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${speed < 0.5 ? 0 : (speed / TOP_SPEED) * 100} 200`}
          opacity={speed < 0.5 ? 0 : 1}
        />
      </svg>
      <p className="absolute inset-x-0 bottom-0 text-center leading-none">
        <span data-testid="speed" className="block text-4xl font-extrabold tabular-nums">
          {Math.round(speed)}
        </span>
        <span className="text-sm text-muted">km/h</span>
      </p>
    </div>
  );
}
