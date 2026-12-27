import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ApiError, api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.ts';
import { useLocation } from '../lib/location.ts';
import type { LatLng } from '../lib/trip.ts';
import type { Store } from '../lib/types.ts';
import { Dialog } from './Dialog.tsx';
import { ErrorText } from './Feedback.tsx';
import { Map } from './Map.tsx';

const position = () =>
  new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10_000, enableHighAccuracy: true }),
  ).catch(() => {
    throw new ApiError(0, 'NO_LOCATION', 'We could not read your location. Choose an area below instead.');
  });

export function LocationDialog() {
  const { choose, setDialogOpen } = useLocation.getState();
  const addresses = useAuth((s) => s.user?.addresses ?? null);
  const stores = useQuery({ queryKey: ['stores'], queryFn: () => api<Store[]>('/commerce/stores') });
  const pick = useMutation({ mutationFn: choose });
  const detect = useMutation({
    mutationFn: async () => {
      const { coords } = await position();
      await choose({ label: 'Current location', lat: coords.latitude, lng: coords.longitude });
    },
  });
  // Undefined: map closed. Null: map open, nothing chosen yet.
  const [pin, setPin] = useState<LatLng | null | undefined>(undefined);
  const markers = useMemo(() => (pin ? [{ id: 'pin', ...pin, icon: '📍', label: 'Delivery point' }] : []), [pin]);
  const busy = pick.isPending || detect.isPending;

  return (
    <Dialog title="Where should we deliver?" onClose={() => setDialogOpen(false)}>
      <div className="space-y-4 overflow-y-auto p-5">
        <button type="button" className="btn w-full" disabled={busy} onClick={() => detect.mutate()}>
          {detect.isPending ? 'Finding you…' : 'Use my current location'}
        </button>
        {pin === undefined ? (
          <button type="button" className="btn-quiet w-full" disabled={busy} onClick={() => setPin(null)}>
            Choose on the map
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted">Tap your building. We deliver inside the green circles.</p>
            <Map
              label="Map for choosing your location"
              className="h-72"
              areas={stores.data}
              markers={markers}
              onPick={(lat, lng) => setPin({ lat, lng })}
            />
            <button
              type="button"
              className="btn w-full"
              disabled={busy || !pin}
              onClick={() => pin && pick.mutate({ label: 'Pinned location', ...pin })}
            >
              Deliver here
            </button>
          </div>
        )}
        <ErrorText error={detect.error ?? pick.error ?? stores.error} />
        {addresses && addresses.length > 0 && (
          <Choices
            title="Your addresses"
            busy={busy}
            options={addresses.map((a) => ({ key: a.id, title: a.label, detail: `${a.line1}, ${a.line2}`, lat: a.lat, lng: a.lng }))}
            onPick={(o) => pick.mutate({ label: o.title, lat: o.lat, lng: o.lng })}
          />
        )}
        <Choices
          title="Areas we serve"
          busy={busy}
          options={(stores.data ?? []).map((s) => ({ key: s.id, title: s.area, detail: s.city, lat: s.lat, lng: s.lng }))}
          onPick={(o) => pick.mutate({ label: o.title, lat: o.lat, lng: o.lng })}
        />
      </div>
    </Dialog>
  );
}

interface Option {
  key: string;
  title: string;
  detail: string;
  lat: number;
  lng: number;
}

function Choices(props: { title: string; busy: boolean; options: Option[]; onPick(o: Option): void }) {
  return (
    <section>
      <h3 className="mb-1 font-semibold">{props.title}</h3>
      <ul className="divide-y divide-line">
        {props.options.map((o) => (
          <li key={o.key}>
            <button
              type="button"
              disabled={props.busy}
              onClick={() => props.onPick(o)}
              className="min-h-12 w-full py-2 text-left hover:text-beet"
            >
              <span className="block font-medium">{o.title}</span>
              <span className="block text-sm text-muted">{o.detail}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
