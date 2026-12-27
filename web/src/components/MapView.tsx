import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { pointAt, type LatLng, type Track } from '../lib/trip.ts';

export interface Marker extends LatLng {
  id: string;
  /** 'scooter' is drawn from above and turned to its heading. */
  icon: string;
  label: string;
  heading?: number;
}
export interface MapProps {
  label: string;
  markers: Marker[];
  onPick?(lat: number, lng: number): void;
  className?: string;
  /** Circles, for example the areas that stores deliver to. */
  areas?: (LatLng & { radiusMeters: number })[];
  track?: Track;
  covered?: number;
  /** 'follow' stays close to the scooter; 'overview' keeps the scooter and the other markers in view. */
  camera?: 'follow' | 'overview';
}

/** OpenStreetMap's public tiles suit light use only. Set VITE_MAP_TILE_URL to your own provider for real traffic. */
const TILES = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const SCOOTER = `<svg viewBox="0 0 40 40" width="44" height="44">
  <circle cx="20" cy="20" r="18" fill="#8f1d4f" stroke="#fff" stroke-width="3"/>
  <rect x="18.2" y="6" width="3.6" height="7" rx="1.8" fill="#fff"/>
  <path d="M11 14.5q9-5 18 0" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
  <rect x="15.5" y="14" width="9" height="17" rx="4.5" fill="#fff"/>
  <circle cx="20" cy="19.5" r="3.4" fill="#1f1a24"/>
  <rect x="16.5" y="25" width="7" height="6" rx="1.2" fill="#f0b429"/>
</svg>`;

const iconFor = (icon: string) =>
  icon === 'scooter'
    ? L.divIcon({ html: SCOOTER, className: '', iconSize: [44, 44], iconAnchor: [22, 22] })
    : L.divIcon({ html: icon, className: 'text-3xl leading-none text-center', iconSize: [36, 36], iconAnchor: [18, 32] });

const at = (p: LatLng): L.LatLngTuple => [p.lat, p.lng];

export default function MapView(props: MapProps) {
  const { label, markers, onPick, areas, track, covered = 0, camera, className = 'h-64' } = props;
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const drawn = useRef<Record<string, L.Marker>>({});
  const lines = useRef<{ behind: L.Polyline; ahead: L.Polyline } | null>(null);
  const lastFit = useRef(0);
  const pick = useRef(onPick);
  // Set once the person moves the map themselves, so that it does not fight them.
  const [released, setReleased] = useState(false);
  useEffect(() => {
    pick.current = onPick;
  });

  useEffect(() => {
    const m = L.map(box.current!, { scrollWheelZoom: false, zoomAnimation: false }).setView([28.45, 77.06], 12);
    L.tileLayer(TILES, { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m);
    m.on('click', (e) => pick.current?.(e.latlng.lat, e.latlng.lng));
    m.on('dragstart', () => setReleased(true));
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(box.current!);
    map.current = m;
    return () => {
      resize.disconnect();
      m.remove();
      map.current = null;
      drawn.current = {};
      lines.current = null;
    };
  }, []);

  useEffect(() => {
    if (!areas?.length) return;
    const circles = L.featureGroup(
      areas.map((a) => L.circle(at(a), { radius: a.radiusMeters, color: '#1c6b3f', weight: 1.5, fillOpacity: 0.08, interactive: false })),
    ).addTo(map.current!);
    map.current!.fitBounds(circles.getBounds(), { animate: false });
    return () => void circles.remove();
  }, [areas]);

  useEffect(() => {
    if (!track) return;
    const points = track.points.map(at);
    const casing = L.polyline(points, { color: '#fff', weight: 10, interactive: false }).addTo(map.current!);
    const ahead = L.polyline(points, { color: '#8f1d4f', weight: 6, interactive: false }).addTo(map.current!);
    const behind = L.polyline([], { color: '#9a93a3', weight: 6, interactive: false }).addTo(map.current!);
    lines.current = { ahead, behind };
    return () => {
      for (const line of [casing, ahead, behind]) line.remove();
      lines.current = null;
    };
  }, [track]);

  useEffect(() => {
    if (!track || !lines.current) return;
    const here = pointAt(track, covered);
    const points = track.points.map(at);
    lines.current.behind.setLatLngs([...points.slice(0, here.segment + 1), at(here)]);
    lines.current.ahead.setLatLngs([at(here), ...points.slice(here.segment + 1)]);
  }, [track, covered]);

  useEffect(() => {
    const m = map.current!;
    let changed = false;
    for (const marker of markers) {
      const existing = drawn.current[marker.id];
      if (existing) existing.setLatLng(at(marker));
      else {
        drawn.current[marker.id] = L.marker(at(marker), {
          icon: iconFor(marker.icon),
          alt: marker.label,
          title: marker.label,
          keyboard: false,
          interactive: false,
          zIndexOffset: marker.icon === 'scooter' ? 1000 : 0,
        }).addTo(m);
        changed = true;
      }
      const picture = drawn.current[marker.id]!.getElement()?.querySelector('svg');
      if (picture) picture.style.transform = `rotate(${marker.heading ?? 0}deg)`;
    }
    for (const id of Object.keys(drawn.current)) {
      if (markers.some((x) => x.id === id)) continue;
      drawn.current[id]!.remove();
      delete drawn.current[id];
      changed = true;
    }

    const scooter = markers.find((x) => x.icon === 'scooter');
    if (camera === 'follow' && scooter) {
      if (!released) m.setView(at(scooter), changed ? 17 : m.getZoom(), { animate: false });
      return;
    }
    const bounds = L.latLngBounds(markers.map(at));
    // With areas shown, the person is choosing a spot, and the map must stay where they put it.
    if (changed && markers.length > 0 && !areas) {
      m.fitBounds(bounds, { padding: [40, 40], maxZoom: 16, animate: false });
      lastFit.current = performance.now();
    } else if (camera === 'overview' && scooter && !released && performance.now() - lastFit.current > 4000) {
      // Closes in as the rider comes nearer, but only now and then, to stay calm to look at.
      lastFit.current = performance.now();
      if (m.getBoundsZoom(bounds.pad(0.2)) > m.getZoom() || !m.getBounds().contains(at(scooter))) {
        m.fitBounds(bounds, { padding: [40, 40], maxZoom: 17, animate: false });
      }
    }
  }, [markers, camera, released, areas]);

  return (
    <div className="relative isolate">
      <div ref={box} role="application" aria-label={label} className={`w-full rounded-xl ${className}`} />
      {camera && released && (
        <button
          type="button"
          className="btn-quiet absolute right-3 bottom-8 z-1000 shadow-md"
          onClick={() => {
            lastFit.current = 0;
            setReleased(false);
          }}
        >
          Follow rider
        </button>
      )}
    </div>
  );
}
