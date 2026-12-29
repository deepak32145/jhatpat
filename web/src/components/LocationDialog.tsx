import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useLocation as useRoute, useNavigate } from 'react-router';
import { api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.ts';
import { currentPosition, useLocation } from '../lib/location.ts';
import type { Store } from '../lib/types.ts';
import { Dialog } from './Dialog.tsx';
import { ErrorText } from './Feedback.tsx';
import { PlacePicker, type Picked } from './PlacePicker.tsx';

export function LocationDialog() {
  const { choose: setPlace, setDialogOpen } = useLocation.getState();
  const navigate = useNavigate();
  const { pathname } = useRoute();
  const choose = async (place: Parameters<typeof setPlace>[0]) => {
    await setPlace(place);
    // The next step is the store, unless the shopping is already done.
    if (pathname !== '/checkout') await navigate('/stores');
  };
  const addresses = useAuth((s) => s.user?.addresses ?? null);
  const stores = useQuery({ queryKey: ['stores'], queryFn: () => api<Store[]>('/commerce/stores') });
  const pick = useMutation({ mutationFn: choose });
  const detect = useMutation({
    mutationFn: async () => choose({ label: 'Current location', ...(await currentPosition()) }),
  });
  // Undefined: map closed. Null: map open, nothing chosen yet.
  const [pin, setPin] = useState<Picked | null | undefined>(undefined);
  const shops = useMemo(
    () => (stores.data ?? []).map(({ id, name, lat, lng }) => ({ id, lat, lng, icon: '🏪', label: name })),
    [stores.data],
  );
  const areas = useMemo(
    () => (stores.data ?? []).flatMap(({ lat, lng, radiusMeters }) => (radiusMeters ? [{ lat, lng, radiusMeters }] : [])),
    [stores.data],
  );
  const busy = pick.isPending || detect.isPending;

  return (
    <Dialog title="Where should we deliver?" onClose={() => setDialogOpen(false)}>
      <div className="space-y-4 overflow-y-auto p-5">
        <button type="button" className="btn w-full" disabled={busy} onClick={() => detect.mutate()}>
          {detect.isPending ? 'Finding you…' : 'Use my current location'}
        </button>
        {pin === undefined ? (
          <button type="button" className="btn-quiet w-full" disabled={busy} onClick={() => setPin(null)}>
            Search or choose on the map
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted">
              Search for your area or tap your building.
              {areas.length > 0 && ' We deliver inside the green circles.'}
            </p>
            <PlacePicker
              mapLabel="Map for choosing your location"
              className="h-72"
              value={pin}
              onChange={setPin}
              pin={{ icon: '📍', label: 'Delivery point' }}
              others={shops}
              areas={areas}
            />
            <button
              type="button"
              className="btn w-full"
              disabled={busy || !pin}
              onClick={() => pin && pick.mutate({ label: pin.name ?? 'Pinned location', lat: pin.lat, lng: pin.lng })}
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
          title={areas.length > 0 ? 'Areas we serve' : 'Near our stores'}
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
