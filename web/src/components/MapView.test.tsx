import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { measure } from '../lib/trip.ts';
import type { EngineEvents, Marker, Provider } from '../map/engine.ts';
import { ROUTE } from '../test/data.ts';
import { MapView, type MapProps } from './MapView.tsx';

const track = measure(ROUTE);
const scooter = (lat: number): Marker => ({ id: 'rider', icon: 'scooter', label: 'You', lat, lng: 77.21 });
const home: Marker = { id: 'home', icon: '🏠', label: 'Home', lat: 28.53, lng: 77.21 };

/** A map that only remembers what it was told. */
function show(props: Partial<MapProps>, name: Provider['name'] = 'google') {
  let look = { center: { lat: 0, lng: 0 }, zoom: 3 };
  let events!: EngineEvents;
  const engine = {
    look: () => look,
    view: vi.fn((center, zoom) => void (look = { center, zoom })),
    place: vi.fn(), remove: vi.fn(), areas: vi.fn(), route: vi.fn(), traffic: vi.fn(), destroy: vi.fn(),
  };
  const provider: Provider = {
    name,
    create(_box, _start, e) {
      events = e;
      return engine;
    },
  };
  const element = (p: Partial<MapProps>) => <MapView label="Map" markers={[]} provider={provider} {...p} />;
  const view = render(element(props));
  return { engine, get events() { return events; }, update: (p: Partial<MapProps>) => view.rerender(element(p)), unmount: view.unmount };
}

it('follows the scooter until someone moves the map', async () => {
  const user = userEvent.setup();
  const map = show({ camera: 'follow', track, markers: [scooter(28.52)] });
  expect(map.engine.view).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 28.52 }), 17);
  map.update({ camera: 'follow', track, markers: [scooter(28.521)] });
  expect(map.engine.view).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 28.521 }), 17);
  act(() => map.events.onDrag());
  const calls = map.engine.view.mock.calls.length;
  map.update({ camera: 'follow', track, markers: [scooter(28.522)] });
  expect(map.engine.view).toHaveBeenCalledTimes(calls);
  await user.click(screen.getByRole('button', { name: 'Back to the rider' }));
  expect(map.engine.view).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 28.522 }), 17);

  await user.click(screen.getByRole('button', { name: 'Whole route' }));
  expect(map.engine.look().zoom).toBeLessThan(17);
  await user.click(screen.getByRole('button', { name: 'Close-up' }));
  expect(map.engine.look().zoom).toBe(17);
});

it('closes in as the rider comes nearer, but only now and then', () => {
  let time = 100_000;
  vi.spyOn(performance, 'now').mockImplementation(() => time);
  const at = (lat: number, covered: number): Partial<MapProps> => ({ camera: 'overview', track, covered, markers: [home, scooter(lat)] });
  const map = show(at(28.52, 0));
  const calls = map.engine.view.mock.calls.length;
  const zoom = map.engine.look().zoom;
  time += 1000;
  map.update(at(28.529, 1000));
  expect(map.engine.view).toHaveBeenCalledTimes(calls);
  time += 5000;
  map.update(at(28.5295, 1056));
  expect(map.engine.look().zoom).toBeGreaterThan(zoom);
  // Nothing much changed: the view stays calm. Out of sight: it moves at once.
  const calm = map.engine.view.mock.calls.length;
  time += 5000;
  map.update(at(28.5295, 1056));
  expect(map.engine.view).toHaveBeenCalledTimes(calm);
  time += 5000;
  map.update(at(28.7, 1056));
  expect(map.engine.view).toHaveBeenCalledTimes(calm + 1);
  // The customer's own view stays as it is.
  act(() => map.events.onDrag());
  const now = map.engine.view.mock.calls.length;
  time += 5000;
  map.update(at(28.5296, 1066));
  expect(map.engine.view).toHaveBeenCalledTimes(now);
});

it('stays where it is while a place is being picked', () => {
  const onPick = vi.fn();
  const onPin = vi.fn();
  const map = show({ onPick, onPin, markers: [home] }, 'osm');
  const calls = map.engine.view.mock.calls.length;
  map.update({ onPick, onPin, markers: [home, { ...home, id: 'pin' }] });
  expect(map.engine.view).toHaveBeenCalledTimes(calls);
  map.events.onClick({ lat: 1, lng: 2 });
  map.events.onPin('home');
  expect(onPick).toHaveBeenCalledWith(1, 2);
  expect(onPin).toHaveBeenCalledWith('home');
  map.update({ onPick, markers: [home], focus: { lat: 5, lng: 6 } });
  expect(map.engine.remove).toHaveBeenCalledWith('pin');
  expect(map.engine.view).toHaveBeenLastCalledWith({ lat: 5, lng: 6 }, 16);
  map.events.onPin('home');
  expect(screen.queryByText(/OpenStreetMap contributors/)).toBeNull();
});

it('does not mind taps when nothing listens', () => {
  const map = show({});
  map.events.onClick({ lat: 1, lng: 2 });
  map.events.onPin('x');
  expect(map.engine.view).not.toHaveBeenCalled();
});

it('shows delivery areas, and takes them away again', () => {
  const areas = [{ ...home, radiusMeters: 5000 }];
  const map = show({ areas });
  expect(map.engine.areas).toHaveBeenLastCalledWith(areas);
  map.unmount();
  expect(map.engine.areas).toHaveBeenLastCalledWith([]);
  expect(map.engine.destroy).toHaveBeenCalled();
});

it('has live traffic only on Google ride maps', async () => {
  const ride = show({ camera: 'overview' });
  expect(ride.engine.traffic).toHaveBeenLastCalledWith(true);
  await userEvent.click(screen.getByRole('button', { name: 'Traffic' }));
  expect(ride.engine.traffic).toHaveBeenLastCalledWith(false);
  ride.unmount();
  expect(show({}).engine.traffic).toHaveBeenLastCalledWith(false);
  show({ camera: 'overview' }, 'osm');
  expect(screen.queryByRole('button', { name: 'Traffic' })).toBeNull();
});
