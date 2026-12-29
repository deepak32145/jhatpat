import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ApiError, api } from './api.ts';
import type { Store, StoreNear } from './types.ts';

interface Place {
  label: string;
  lat: number;
  lng: number;
}
interface LocationState {
  place: Place | null;
  store: Store | null;
  etaMinutes: number;
  dialogOpen: boolean;
  setDialogOpen(open: boolean): void;
  /**
   * Keeps the chosen store if it delivers to the place, and otherwise takes the nearest one that does. Rejects, and
   * changes nothing, when nobody delivers there.
   */
  choose(place: Place): Promise<void>;
  shopFrom(near: StoreNear): void;
}

export const currentPosition = () =>
  new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10_000, enableHighAccuracy: true }),
  ).then(
    ({ coords }) => ({ lat: coords.latitude, lng: coords.longitude }),
    () => {
      throw new ApiError(0, 'NO_LOCATION', 'We could not read your location. Search for it or tap the map instead.');
    },
  );

export const storesNear = ({ lat, lng }: { lat: number; lng: number }) =>
  api<StoreNear[]>(`/commerce/stores/near?lat=${lat}&lng=${lng}`);

export const useLocation = create<LocationState>()(
  persist(
    (set, get) => ({
      place: null,
      store: null,
      etaMinutes: 0,
      dialogOpen: false,
      setDialogOpen: (dialogOpen) => set({ dialogOpen }),
      async choose(place) {
        const serving = (await storesNear(place)).filter((s) => s.serves);
        const found = serving.find((s) => s.store.id === get().store?.id) ?? serving[0];
        if (!found) throw new ApiError(404, 'NOT_SERVICEABLE', 'We do not deliver to this location yet.');
        set({ place, store: found.store, etaMinutes: found.etaMinutes, dialogOpen: false });
      },
      shopFrom: ({ store, etaMinutes }) => set({ store, etaMinutes }),
    }),
    { name: 'jp_location', partialize: ({ place, store, etaMinutes }) => ({ place, store, etaMinutes }) },
  ),
);
