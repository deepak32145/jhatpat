import { useCallback, useEffect, useRef, useState } from 'react';
import { useSendPosition } from './realtime.ts';
import { startTicker } from './ticker.ts';
import { hasArrived, pointAt, type Leg, type Track } from './trip.ts';

export const TOP_SPEED = 60;
export const CRUISE_SPEED = 40;

export interface Ride {
  /** Metres along the route. */
  covered: number;
  /** Kilometres per hour. */
  speed: number;
  averageSpeed: number;
  /** Seconds since setting off, stops included, in the scooter's own time. Distance and speed match this clock. */
  elapsed: number;
}
export interface Controls {
  accelerate: boolean;
  brake: boolean;
  cruise: boolean;
  /** How much faster than real time the scooter's clock runs. Its speed in km/h is not affected. */
  pace: number;
}

/** Moves the scooter on by `seconds`. Speeds change in km/h per second, roughly like a 110cc scooter. */
export function ride(now: Ride, controls: Controls, seconds: number, track: Track): Ride {
  const { total } = track;
  let change = -3; // rolling to a stop
  if (controls.brake) change = -28;
  else if (controls.accelerate) change = 12 * (1 - now.speed / TOP_SPEED) + 1;
  else if (controls.cruise) change = now.speed < CRUISE_SPEED ? 9 : 0;

  const speed = Math.min(Math.max(now.speed + change * seconds, 0), TOP_SPEED);
  const covered = Math.min(now.covered + ((now.speed + speed) / 2 / 3.6) * seconds * controls.pace, total);
  const blend = Math.min(seconds * 0.08, 1);
  return {
    covered,
    speed: covered >= total ? 0 : speed,
    averageSpeed: now.averageSpeed + (speed - now.averageSpeed) * blend,
    // The clock stops at the door.
    elapsed: now.elapsed + (hasArrived(track, now.covered) && now.speed === 0 ? 0 : seconds * controls.pace),
  };
}

/** Runs the scooter and shares its position once a second. */
export function useScooter(orderId: string, leg: Leg, track: Track, start: Pick<Ride, 'covered' | 'elapsed'>) {
  const sendPosition = useSendPosition(orderId);
  const [state, setState] = useState<Ride>({ ...start, speed: 0, averageSpeed: 25 });
  const [controls, setControls] = useState<Controls>({ accelerate: false, brake: false, cruise: false, pace: 1 });
  const latest = useRef({ state, controls });

  const change = useCallback((next: Partial<Controls>) => {
    const merged = { ...latest.current.controls, ...next };
    if (next.brake) merged.cruise = false;
    latest.current.controls = merged;
    setControls(merged);
  }, []);

  useEffect(() => {
    let last = performance.now();
    return startTicker(() => {
      const time = performance.now();
      const next = ride(latest.current.state, latest.current.controls, Math.min((time - last) / 1000, 2), track);
      last = time;
      latest.current.state = next;
      setState(next);
    });
  }, [track]);

  useEffect(() => {
    let sent = -1;
    let idle = 0;
    let last = performance.now();
    const share = () => {
      const { covered, speed, elapsed } = latest.current.state;
      // Standing still, a reminder every five seconds is enough.
      if (covered === sent && ++idle < 5) return;
      idle = 0;
      sent = covered;
      const { lat, lng, heading } = pointAt(track, covered);
      sendPosition({ leg, lat, lng, heading, speed, covered, elapsed, pace: latest.current.controls.pace }, (accepted) => {
        if (!accepted) sent = -1;
      });
    };
    share();
    return startTicker(() => {
      if (performance.now() - last < 1000) return;
      last = performance.now();
      share();
    });
  }, [leg, track, sendPosition]);

  useEffect(() => {
    const key = (down: boolean) => (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowUp') change({ accelerate: down });
      else if (e.key === 'ArrowDown') change({ brake: down });
      else return;
      e.preventDefault();
    };
    const down = key(true);
    const up = key(false);
    const release = () => change({ accelerate: false, brake: false });
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
    };
  }, [change]);

  return { ...state, controls, change };
}
