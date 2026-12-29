import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useLocation as useRoute, useNavigate } from 'react-router';
import { LoadFailed, Loading } from '../components/Feedback.tsx';
import { Map, type Marker } from '../components/Map.tsx';
import { api } from '../lib/api.ts';
import { durationText } from '../lib/format.ts';
import { storesNear, useLocation } from '../lib/location.ts';
import { distanceText } from '../lib/trip.ts';
import type { Store, StoreNear } from '../lib/types.ts';

type Shown = { store: Store } & Partial<StoreNear>;

/** Every store on a map and in a list. The customer decides which one to order from. */
export function StoresPage() {
  const { place, store: current, shopFrom, setDialogOpen } = useLocation();
  const navigate = useNavigate();
  // Checkout sends people here, and wants them back.
  const back = (useRoute().state as { back?: string } | null)?.back ?? '/';
  const [pressed, setPressed] = useState<string | null>(null);
  const stores = useQuery({
    queryKey: ['stores', 'near', place?.lat, place?.lng],
    queryFn: async (): Promise<Shown[]> =>
      place ? storesNear(place) : (await api<Store[]>('/commerce/stores')).map((store) => ({ store })),
    // Stock changes all the time.
    staleTime: 0,
  });
  const selected = pressed ?? (place ? current?.id : null);

  const markers = useMemo(() => {
    const list: Marker[] = (stores.data ?? []).map(({ store, meters }, i) => ({
      id: store.id,
      lat: store.lat,
      lng: store.lng,
      icon: String(i + 1),
      label: `${store.name}${meters === undefined ? '' : `, ${distanceText(meters)}`}`,
      selected: store.id === selected,
    }));
    if (place) list.push({ id: 'home', lat: place.lat, lng: place.lng, icon: '🏠', label: place.label });
    return list;
  }, [stores.data, place, selected]);

  if (stores.isError && !stores.data) return <LoadFailed error={stores.error} retry={() => void stores.refetch()} />;
  if (!stores.data) return <Loading />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Choose your store</h1>
          <p className="text-muted">
            {place ? `${stores.data.length} stores, closest to ${place.label} first.` : 'Tell us where you are to see distances and to order.'}{' '}
            Each store has its own stock.
          </p>
        </div>
        <button type="button" className={place ? 'btn-quiet' : 'btn'} onClick={() => setDialogOpen(true)}>
          {place ? 'Change location' : 'Set my location'}
        </button>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_24rem]">
        <div className="lg:sticky lg:top-24">
          <Map
            label="Map of all stores"
            className="h-72 lg:h-[34rem]"
            markers={markers}
            onPin={(id) => {
              setPressed(id);
              document.getElementById(`store-${id}`)?.scrollIntoView({ block: 'nearest' });
            }}
          />
        </div>
        <ol className="space-y-3">
          {stores.data.map((s, i) => (
            <li
              key={s.store.id}
              id={`store-${s.store.id}`}
              data-testid="store"
              className={`panel flex items-center gap-3 border-2 ${s.store.id === selected ? 'border-beet' : 'border-transparent'}`}
            >
              <span
                aria-hidden
                className={`grid size-9 shrink-0 place-items-center rounded-full border-2 border-beet font-bold ${s.store.id === selected ? 'bg-beet text-white' : 'text-beet'}`}
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-bold">{s.store.name}</h2>
                <Details shown={s} />
              </div>
              {place && (
                <button
                  type="button"
                  className={s.store.id === selected ? 'btn px-4!' : 'btn-quiet'}
                  disabled={!s.serves}
                  aria-label={`Shop from ${s.store.name}`}
                  onClick={() => {
                    shopFrom(s as StoreNear);
                    void navigate(back);
                  }}
                >
                  Shop here
                </button>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function Details({ shown: { store, meters, etaMinutes, serves, itemsInStock } }: { shown: Shown }) {
  if (meters === undefined || etaMinutes === undefined) return <p className="text-sm text-muted">{store.city}</p>;
  return (
    <>
      <p className="text-sm text-muted">
        {distanceText(meters)} ·{' '}
        <span className="whitespace-nowrap">{serves ? durationText(etaMinutes) : 'too far for this store'}</span>
      </p>
      <p className="text-sm text-muted">{itemsInStock} products in stock</p>
    </>
  );
}
