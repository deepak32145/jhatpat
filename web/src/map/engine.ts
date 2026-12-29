import type { LatLng } from '../lib/trip.ts';

export interface Marker extends LatLng {
  id: string;
  /** 'scooter' is drawn from above and turned to its heading. */
  icon: string;
  label: string;
  heading?: number;
  /** Set on a pin that can be pressed. Its icon is then a short text, such as a number, in a circle. */
  selected?: boolean;
}
export type Area = LatLng & { radiusMeters: number };

/** What a map library must be able to do. When to do it is decided once, in MapView. */
export interface Engine {
  look(): { center: LatLng; zoom: number };
  view(center: LatLng, zoom: number): void;
  /** Adds the marker, or moves the one with the same id. */
  place(marker: Marker): void;
  remove(id: string): void;
  /** Replaces the circles. */
  areas(areas: Area[]): void;
  /** Replaces the route: the part already ridden, and the rest. */
  route(behind: LatLng[], ahead: LatLng[]): void;
  /** Live traffic on the roads. Only where the map library has it. */
  traffic?(on: boolean): void;
  destroy(): void;
}
export interface EngineEvents {
  onClick(at: LatLng): void;
  onDrag(): void;
  onPin(id: string): void;
}
export interface Provider {
  name: 'google' | 'osm';
  create(box: HTMLElement, start: { center: LatLng; zoom: number }, events: EngineEvents): Engine;
}

export const COLORS = { area: '#1c6b3f', ahead: '#8f1d4f', behind: '#9a93a3', casing: '#fff' };

const SCOOTER = `<svg viewBox="0 0 40 40" width="44" height="44">
  <circle cx="20" cy="20" r="18" fill="#8f1d4f" stroke="#fff" stroke-width="3"/>
  <rect x="18.2" y="6" width="3.6" height="7" rx="1.8" fill="#fff"/>
  <path d="M11 14.5q9-5 18 0" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
  <rect x="15.5" y="14" width="9" height="17" rx="4.5" fill="#fff"/>
  <circle cx="20" cy="19.5" r="3.4" fill="#1f1a24"/>
  <rect x="16.5" y="25" width="7" height="6" rx="1.2" fill="#f0b429"/>
</svg>`;

export interface Pin {
  element: HTMLElement;
  size: [number, number];
  /** The pixel of the picture that sits on the place. */
  anchor: [number, number];
  update(marker: Marker): void;
}

const ROUND = 'pointer-events-auto grid size-9 place-items-center rounded-full border-2 text-base font-bold shadow-md';

export function drawPin({ id, icon, label, selected }: Marker, onPin: (id: string) => void): Pin {
  const pressable = selected !== undefined;
  const element = document.createElement(pressable ? 'button' : 'div');
  element.dataset.testid = 'map-marker';
  element.title = label;
  if (!pressable) element.setAttribute('role', 'img');
  element.setAttribute('aria-label', label);
  const scooter = icon === 'scooter';
  if (scooter) element.innerHTML = SCOOTER;
  else if (pressable) {
    element.textContent = icon;
    element.addEventListener('click', (e) => {
      // Not also a tap on the map underneath.
      e.stopPropagation();
      onPin(id);
    });
  } else {
    element.textContent = icon;
    element.className = 'text-3xl leading-none text-center';
  }
  return {
    element,
    size: scooter ? [44, 44] : [36, 36],
    anchor: scooter ? [22, 22] : pressable ? [18, 18] : [18, 32],
    update({ heading, selected: on }) {
      if (scooter) element.style.transform = `rotate(${heading ?? 0}deg)`;
      if (!pressable) return;
      element.setAttribute('aria-pressed', String(on));
      element.className = `${ROUND} ${on ? 'border-white bg-beet text-white' : 'border-beet bg-white text-beet'}`;
    },
  };
}
