import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { create } from 'zustand';
import { refresh } from './api.ts';
import { useAuth } from './auth.ts';
import { coveredAt, legOf, type Leg, type Track } from './trip.ts';
import type { Order } from './types.ts';

export interface RiderLocation {
  /** Distances start again at zero with each leg. */
  leg: Leg;
  lat: number;
  lng: number;
  at: number;
  heading?: number;
  /** Kilometres per hour. */
  speed?: number;
  /** Metres along the route of this leg. */
  covered?: number;
  /** Demo rides: seconds on the way in the scooter's own time, and how much faster than real time that runs. */
  elapsed?: number;
  pace?: number;
}

/** In a store rather than a variable, because pages can mount before the connection is created. */
const useSocket = create<{ socket: Socket | null }>()(() => ({ socket: null }));

function expiresSoon(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { exp: number };
    return payload.exp * 1000 - Date.now() < 30_000;
  } catch {
    return true;
  }
}

/**
 * Keeps one connection while signed in. Events only say what changed; the data is then read again over HTTP,
 * so a missed event can never leave wrong data on the screen for longer than the next poll.
 */
export function useRealtime() {
  const queryClient = useQueryClient();
  const userId = useAuth((s) => s.user?.id);

  useEffect(() => {
    if (!userId) return;
    const s = io({
      transports: ['websocket'],
      auth: async (done) => {
        const token = useAuth.getState().token;
        const usable = token && !expiresSoon(token) ? token : await refresh().catch(() => null);
        done({ token: usable ?? '' });
      },
    });
    useSocket.setState({ socket: s });
    const reload = () => {
      for (const key of ['orders', 'rider', 'admin-orders', 'admin-summary']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    };
    let connectedBefore = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    s.on('connect', () => {
      if (connectedBefore) reload();
      connectedBefore = true;
    });
    s.on('order:updated', reload);
    // Socket.IO does not reconnect by itself after the server ends the connection (token expiry) or refuses it.
    s.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') s.connect();
    });
    s.on('connect_error', () => {
      if (!s.active) retry = setTimeout(() => s.connect(), 5000);
    });
    return () => {
      clearTimeout(retry);
      s.disconnect();
      useSocket.setState({ socket: null });
    };
  }, [userId, queryClient]);
}

/** The rider's latest position on the current leg. */
export function useRiderLocation(order: Order): RiderLocation | null {
  const orderId = order.id;
  const leg = legOf(order);
  const s = useSocket((state) => state.socket);
  const [location, setLocation] = useState<RiderLocation | null>(null);
  useEffect(() => {
    if (!s) return;
    const onMove = (e: { orderId: string; location: RiderLocation }) => {
      if (e.orderId === orderId) setLocation(e.location);
    };
    const askLast = () =>
      s.emit('order:last-location', orderId, (last: RiderLocation | null) => {
        if (last) setLocation((now) => (now && now.at > last.at ? now : last));
      });
    s.on('rider:location', onMove);
    s.on('connect', askLast);
    if (s.connected) askLast();
    return () => {
      s.off('rider:location', onMove);
      s.off('connect', askLast);
    };
  }, [s, orderId]);
  return location?.leg === leg ? location : null;
}

export type Position = Omit<RiderLocation, 'at'>;

/** The reply is false while the realtime service has not heard of the claim yet; send again shortly after. */
export function useSendPosition(orderId: string) {
  const socket = useSocket((state) => state.socket);
  return useCallback(
    (position: Position, reply: (accepted: boolean) => void) => {
      if (socket?.connected) socket.emit('rider:location', { orderId, ...position }, reply);
      else reply(false);
    },
    [socket, orderId],
  );
}

/** Shares the phone's real position. Returns it, or a message if that is not possible. */
export function useShareGps(order: Order, track: Track | undefined) {
  const leg = legOf(order);
  const send = useSendPosition(order.id);
  const [position, setPosition] = useState<Position | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let last: Position | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const share = () => {
      if (!last) return;
      send(last, (accepted) => {
        clearTimeout(retry);
        if (!accepted) retry = setTimeout(share, 1200);
      });
    };
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const here = { lat: coords.latitude, lng: coords.longitude };
        last = {
          leg,
          ...here,
          ...(track ? { covered: coveredAt(track, here, last?.covered ?? 0) } : {}),
          ...(coords.speed === null ? {} : { speed: coords.speed * 3.6 }),
          ...(coords.heading === null || Number.isNaN(coords.heading) ? {} : { heading: coords.heading }),
        };
        setPosition(last);
        setProblem(null);
        share();
      },
      () => setProblem('Turn on location access so the customer can follow the delivery.'),
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    // Repeats the position while standing still, for example at a traffic light.
    const timer = setInterval(share, 10_000);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
      clearTimeout(retry);
    };
  }, [send, track, leg]);
  return { position: position?.leg === leg ? position : null, problem };
}
