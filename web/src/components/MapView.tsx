import { useEffect, useRef, useState } from 'react';
import { pointAt, type LatLng, type Track } from '../lib/trip.ts';
import type { Area, Engine, Marker, Provider } from '../map/engine.ts';
import { corners, frame, isVisible } from '../map/frame.ts';

export interface MapProps {
  label: string;
  markers: Marker[];
  onPick?(lat: number, lng: number): void;
  /** For markers with `selected` set. */
  onPin?(id: string): void;
  className?: string;
  /** Circles, for example the areas that stores deliver to. */
  areas?: Area[];
  track?: Track;
  covered?: number;
  /** Moves the map here each time it changes, for example to a search result. */
  focus?: LatLng;
  /** What to show first: 'follow' stays close to the scooter; 'overview' keeps the rest of the way in view. */
  camera?: 'follow' | 'overview';
}

const START = { center: { lat: 28.45, lng: 77.06 }, zoom: 12 };

export function MapView(props: MapProps & { provider: Provider }) {
  const { provider, label, markers, onPick, onPin, areas, track, covered = 0, focus, className = 'h-64' } = props;
  const box = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine>(null);
  const shown = useRef(new Set<string>());
  const lastFit = useRef(0);
  /** What the camera was last set up for. */
  const framed = useRef<{ track?: Track | undefined; camera?: string | undefined; any: boolean }>({ any: false });
  const [camera, setCamera] = useState(props.camera);
  // Only ride maps have it; on the others it would distract from choosing a place.
  const hasTraffic = provider.name === 'google' && camera !== undefined;
  const [traffic, setTraffic] = useState(true);
  const pick = useRef(onPick);
  const pin = useRef(onPin);
  const picking = Boolean(onPick);
  // Set once the person moves the map themselves, so that it does not fight them.
  const [released, setReleased] = useState(false);
  useEffect(() => {
    pick.current = onPick;
    pin.current = onPin;
  });
  const size = () => ({ width: box.current!.clientWidth, height: box.current!.clientHeight });

  useEffect(() => {
    const map = provider.create(box.current!, START, {
      onClick: ({ lat, lng }) => pick.current?.(lat, lng),
      onDrag: () => setReleased(true),
      onPin: (id) => pin.current?.(id),
    });
    engine.current = map;
    return () => {
      map.destroy();
      engine.current = null;
      shown.current = new Set();
      framed.current = { any: false };
    };
  }, [provider]);

  useEffect(() => engine.current!.traffic?.(hasTraffic && traffic), [hasTraffic, traffic, provider]);

  useEffect(() => {
    if (!areas?.length) return;
    const map = engine.current!;
    map.areas(areas);
    const { center, zoom } = frame(areas.flatMap(corners), size(), 16);
    map.view(center, zoom);
    framed.current.any = true;
    return () => map.areas([]);
  }, [areas, provider]);

  useEffect(() => {
    if (!track) return engine.current!.route([], []);
    const here = pointAt(track, covered);
    engine.current!.route(
      [...track.points.slice(0, here.segment + 1), here],
      [here, ...track.points.slice(here.segment + 1)],
    );
  }, [track, covered, provider]);

  useEffect(() => {
    const map = engine.current!;
    let changed = false;
    for (const marker of markers) {
      map.place(marker);
      if (!shown.current.has(marker.id)) changed = true;
      shown.current.add(marker.id);
    }
    for (const id of shown.current) {
      if (markers.some((x) => x.id === id)) continue;
      map.remove(id);
      shown.current.delete(id);
      changed = true;
    }

    const scooter = markers.find((x) => x.icon === 'scooter');
    const last = framed.current;
    const fresh = changed || last.track !== track || last.camera !== camera;
    framed.current = { track, camera, any: last.any || markers.length > 0 };
    if (camera === 'follow' && scooter) {
      if (!released) map.view(scooter, fresh ? 17 : map.look().zoom);
      return;
    }
    if (markers.length === 0) return;
    // While choosing a spot, the map must stay where the person put it.
    if (picking ? last.any : !fresh && (!scooter || released || performance.now() - lastFit.current < 4000)) return;
    lastFit.current = performance.now();
    const points: LatLng[] = [...markers];
    if (track) points.push(...track.points.slice(pointAt(track, covered).segment + 1));
    // Closes in as the rider comes nearer, but only now and then, to stay calm to look at.
    const look = map.look();
    if (fresh || frame(points, size(), 17, 1.4).zoom > look.zoom || !isVisible(scooter!, look, size())) {
      const { center, zoom } = frame(points, size(), fresh ? 16 : 17);
      map.view(center, zoom);
    }
  }, [markers, camera, released, picking, track, covered, provider]);

  useEffect(() => {
    if (focus) engine.current!.view(focus, 16);
  }, [focus, provider]);

  const show = (next: typeof camera) => {
    lastFit.current = 0;
    setReleased(false);
    setCamera(next);
  };

  return (
    <div>
      <div className="relative isolate">
        <div
          ref={box}
          role="application"
          aria-label={label}
          data-provider={provider.name}
          className={`w-full overflow-hidden rounded-xl ${className}`}
        />
        {camera && (
          <div className="absolute right-3 bottom-8 z-1000 flex flex-col items-end gap-2">
            {released && (
              <button type="button" className="btn-quiet shadow-md" onClick={() => show(camera)}>
                Back to the rider
              </button>
            )}
            {hasTraffic && (
              <button
                type="button"
                aria-pressed={traffic}
                className="btn-quiet shadow-md aria-pressed:border-leaf aria-pressed:bg-leaf-tint aria-pressed:text-leaf"
                onClick={() => setTraffic(!traffic)}
              >
                Traffic
              </button>
            )}
            {track && (
              <button
                type="button"
                className="btn-quiet shadow-md"
                onClick={() => show(camera === 'follow' ? 'overview' : 'follow')}
              >
                {camera === 'follow' ? 'Whole route' : 'Close-up'}
              </button>
            )}
          </div>
        )}
      </div>
      {provider.name === 'google' && (
        <p className="py-1 text-right text-xs text-muted">Routes and search: © OpenStreetMap contributors</p>
      )}
    </div>
  );
}
