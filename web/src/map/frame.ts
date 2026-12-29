import type { LatLng } from '../lib/trip.ts';
import type { Area } from './engine.ts';

/** Web Mercator, as used by both map libraries: the whole world is 256 pixels wide at zoom 0. */
const WORLD = 256;

function project({ lat, lng }: LatLng) {
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI) };
}
const unproject = (x: number, y: number): LatLng => ({
  lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
  lng: x * 360 - 180,
});

export interface Size {
  width: number;
  height: number;
}

/** The closest view that shows all points. `loose` above 1 leaves that much more room around them. */
export function frame(points: LatLng[], { width, height }: Size, maxZoom: number, loose = 1) {
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of points) {
    const { x, y } = project(p);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const room = (pixels: number, share: number) => Math.max(pixels - 80, 40) / (share * loose * WORLD);
  const zoom = Math.floor(Math.log2(Math.min(room(width, right - left), room(height, bottom - top))));
  return { center: unproject((left + right) / 2, (top + bottom) / 2), zoom: Math.min(Math.max(zoom, 2), maxZoom) };
}

export function isVisible(point: LatLng, look: { center: LatLng; zoom: number }, { width, height }: Size): boolean {
  const a = project(point);
  const b = project(look.center);
  const scale = WORLD * 2 ** look.zoom;
  return Math.abs(a.x - b.x) * scale <= width / 2 && Math.abs(a.y - b.y) * scale <= height / 2;
}

/** Two opposite corners of the square around a circle. */
export function corners({ lat, lng, radiusMeters }: Area): LatLng[] {
  const dLat = radiusMeters / 111_320;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  return [
    { lat: lat - dLat, lng: lng - dLng },
    { lat: lat + dLat, lng: lng + dLng },
  ];
}
