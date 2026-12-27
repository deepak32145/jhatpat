import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from './api.ts';
import type { Store } from './types.ts';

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
  /** Finds the store for a place. Rejects, and changes nothing, when nobody delivers there. */
  choose(place: Place): Promise<void>;
}

export const useLocation = create<LocationState>()(
  persist(
    (set) => ({
      place: null,
      store: null,
      etaMinutes: 0,
      dialogOpen: false,
      setDialogOpen: (dialogOpen) => set({ dialogOpen }),
      async choose(place) {
        const found = await api<{ store: Store; etaMinutes: number }>(
          `/commerce/stores/nearest?lat=${place.lat}&lng=${place.lng}`,
        );
        set({ place, store: found.store, etaMinutes: found.etaMinutes, dialogOpen: false });
      },
    }),
    { name: 'jp_location', partialize: ({ place, store, etaMinutes }) => ({ place, store, etaMinutes }) },
  ),
);
