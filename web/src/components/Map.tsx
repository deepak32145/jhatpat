import { useEffect } from 'react';
import { startProvider, useProvider } from '../map/provider.ts';
import { MapView, type MapProps } from './MapView.tsx';

export type { MapProps } from './MapView.tsx';
export type { Marker } from '../map/engine.ts';

/** The map libraries are large and only a few screens need them, so they load with the first map. */
export function Map(props: MapProps) {
  const provider = useProvider((s) => s.provider);
  useEffect(() => void startProvider(), []);
  if (!provider) return <div className={`rounded-xl bg-ground ${props.className ?? 'h-64'}`} />;
  return <MapView key={provider.name} provider={provider} {...props} />;
}
