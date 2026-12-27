import { Suspense, lazy } from 'react';
import type { MapProps } from './MapView.tsx';

export type { Marker } from './MapView.tsx';

// The map library is large and only a few screens need it.
const MapView = lazy(() => import('./MapView.tsx'));

export function Map(props: MapProps) {
  return (
    <Suspense fallback={<div className={`rounded-xl bg-ground ${props.className ?? 'h-64'}`} />}>
      <MapView {...props} />
    </Suspense>
  );
}
