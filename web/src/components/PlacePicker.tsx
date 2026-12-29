import { useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../lib/api.ts';
import type { LatLng } from '../lib/trip.ts';
import { ErrorText } from './Feedback.tsx';
import { Map, type MapProps, type Marker } from './Map.tsx';

export interface Picked extends LatLng {
  /** Known only for a place that was found by name. */
  name?: string;
}
interface Found extends LatLng {
  name: string;
  area: string;
}
interface Props {
  mapLabel: string;
  value: Picked | null;
  onChange(place: Picked): void;
  pin: Pick<Marker, 'icon' | 'label'>;
  /** Shown for orientation. */
  others?: Marker[];
  areas?: MapProps['areas'];
  className?: string;
}

/** Search for a place, or tap it on the map. */
export function PlacePicker({ mapLabel, value, onChange, pin, others, areas, className }: Props) {
  const [text, setText] = useState('');
  const [focus, setFocus] = useState<LatLng>();
  const search = useMutation({ mutationFn: (q: string) => api<Found[]>(`/commerce/places?q=${encodeURIComponent(q)}`) });
  const { icon, label } = pin;
  const markers = useMemo(
    () => [...(others ?? []), ...(value ? [{ id: 'pin', lat: value.lat, lng: value.lng, icon, label }] : [])],
    [others, value, icon, label],
  );
  const go = () => text.trim() && !search.isPending && search.mutate(text.trim());

  return (
    <div className="space-y-2">
      {/* Not a form, because this also appears inside the address form. */}
      <div role="search" className="flex gap-2">
        <input
          className="field min-w-0 flex-1"
          aria-label="Search for a place"
          placeholder="Search, e.g. West Patel Nagar"
          maxLength={100}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            go();
          }}
        />
        <button type="button" className="btn-quiet" disabled={search.isPending} onClick={go}>
          {search.isPending ? 'Searching…' : 'Search'}
        </button>
      </div>
      <ErrorText error={search.error} />
      {search.data?.length === 0 && (
        <p role="status" className="text-sm text-muted">
          Nothing found. Try fewer words, or tap the map.
        </p>
      )}
      {search.data && search.data.length > 0 && (
        <ul aria-label="Search results" className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {search.data.map((f, i) => (
            <li key={i}>
              <button
                type="button"
                className="min-h-12 w-full px-3 py-2 text-left hover:text-beet"
                onClick={() => {
                  onChange({ lat: f.lat, lng: f.lng, name: f.name });
                  setFocus({ lat: f.lat, lng: f.lng });
                  search.reset();
                }}
              >
                <span className="block font-medium">{f.name}</span>
                <span className="block text-sm text-muted">{f.area}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Map
        label={mapLabel}
        className={className}
        areas={areas}
        markers={markers}
        focus={focus}
        onPick={(lat, lng) => onChange({ lat, lng })}
      />
    </div>
  );
}
