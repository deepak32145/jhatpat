import { useCallback, useEffect, useRef, useState } from 'react';
import { useSendPosition } from './realtime.ts';
import { pointAt, type Track } from './trip.ts';

export const TOP_SPEED = 60;
export const CRUISE_SPEED = 40;

export interface Ride {
  /** Metres along the route. */
  covered: number;
  /** Kilometres per hour. */
  speed: number;
  averageSpeed: number;
}
export interface Controls {
  accelerate: boolean;
  brake: boolean;
  cruise: boolean;
  /** 1 is real time. The scooter's own speed is not affected. */
  pace: number;
}

/** Moves the scooter on by `seconds`. Speeds change in km/h per second, roughly like a 110cc scooter. */
export function ride(now: Ride, controls: Controls, seconds: number, total: number): Ride {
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
  };
}

/** Runs the scooter and shares its position once a second. */
export function useScooter(orderId: string, track: Track, startAt: number) {
  const sendPosition = useSendPosition(orderId);
  const [state, setState] = useState<Ride>({ covered: startAt, speed: 0, averageSpeed: 25 });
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
    // A timer rather than animation frames, which stop while the customer's tab is in front.
    const timer = setInterval(() => {
      const time = performance.now();
      const next = ride(latest.current.state, latest.current.controls, Math.min((time - last) / 1000, 2), track.total);
      last = time;
      latest.current.state = next;
      setState(next);
    }, 40);
    return () => clearInterval(timer);
  }, [track]);

  useEffect(() => {
    let sent = -1;
    let idle = 0;
    const share = () => {
      const { covered, speed } = latest.current.state;
      // Standing still, a reminder every five seconds is enough.
      if (covered === sent && ++idle < 5) return;
      idle = 0;
      sent = covered;
      const { lat, lng, heading } = pointAt(track, covered);
      sendPosition({ lat, lng, heading, speed, covered }, (accepted) => {
        if (!accepted) sent = -1;
      });
    };
    share();
    const timer = setInterval(share, 1000);
    return () => clearInterval(timer);
  }, [track, sendPosition]);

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
