import type { Order } from './types.ts';

/** A ride has two parts: to the store, and from there to the customer. */
export type Leg = 'PICKUP' | 'DELIVERY';
export const legOf = (order: Order): Leg => (order.status === 'OUT_FOR_DELIVERY' ? 'DELIVERY' : 'PICKUP');

/** Stands for one route. Changes with the leg, and when the rider sets off from somewhere else. */
export const legKey = (order: Order) =>
  legOf(order) === 'DELIVERY' ? 'delivery' : order.tripStart ? `${order.tripStart.lat},${order.tripStart.lng}` : 'none';

export interface LatLng {
  lat: number;
  lng: number;
}
export interface RouteData {
  points: LatLng[];
  steps: { at: number; text: string }[];
  approximate: boolean;
}
/** A route with the distance from the start to each of its points, in metres. */
export interface Track extends RouteData {
  distances: number[];
  total: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

export function metersBetween(a: LatLng, b: LatLng): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

function bearing(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function measure(route: RouteData): Track {
  const distances = [0];
  route.points.forEach((p, i) => {
    if (i > 0) distances.push(distances[i - 1]! + metersBetween(route.points[i - 1]!, p));
  });
  return { ...route, distances, total: distances.at(-1)! };
}

/** The index of the last point at or before a distance; never the final point. */
function segmentAt(track: Track, covered: number): number {
  let low = 0;
  let high = track.points.length - 2;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (track.distances[mid]! <= covered) low = mid;
    else high = mid - 1;
  }
  return low;
}

export function pointAt(track: Track, covered: number): LatLng & { heading: number; segment: number } {
  const segment = segmentAt(track, covered);
  const a = track.points[segment]!;
  const b = track.points[segment + 1]!;
  const length = track.distances[segment + 1]! - track.distances[segment]!;
  const t = length > 0 ? Math.min(Math.max((covered - track.distances[segment]!) / length, 0), 1) : 0;
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t, heading: bearing(a, b), segment };
}

/**
 * How far along the route a GPS position is. Looks only near the previous answer, because a route may pass the
 * same spot twice, for example on both sides of a divided road.
 */
export function coveredAt(track: Track, position: LatLng, previous: number): number {
  let best = previous;
  let nearest = Infinity;
  const end = Math.min(previous + 1000, track.total);
  for (let d = Math.max(previous - 30, 0); d <= end; d += 5) {
    const gap = metersBetween(pointAt(track, d), position);
    if (gap < nearest) {
      nearest = gap;
      best = d;
    }
  }
  return best;
}

export const ARRIVED_WITHIN = 30;
export const hasArrived = (track: Track, covered: number) => track.total - covered <= ARRIVED_WITHIN;

export const distanceText = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/** Assumes at least a slow city pace, so that a red light does not make the arrival time jump to infinity. */
export function minutesLeft(track: Track, covered: number, averageSpeed: number): number {
  return Math.max(1, Math.ceil((track.total - covered) / 1000 / Math.max(averageSpeed, 12) * 60));
}

export function nextStep(track: Track, covered: number): { text: string; inMeters: number } | null {
  const step = track.steps.find((s) => s.at > covered + 5);
  return step ? { text: step.text, inMeters: step.at - covered } : null;
}
