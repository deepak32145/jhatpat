import { createEvent, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { osm } from './osm.ts';

it('drives an OpenStreetMap map', () => {
  const box = document.createElement('div');
  document.body.append(box);
  const events = { onClick: vi.fn(), onDrag: vi.fn(), onPin: vi.fn() };
  const map = osm.create(box, { center: { lat: 28.5, lng: 77.2 }, zoom: 12 }, events);
  expect(map.look().zoom).toBe(12);
  map.view({ lat: 28.6, lng: 77.1 }, 14);
  expect(map.look()).toMatchObject({ zoom: 14, center: { lat: expect.closeTo(28.6, 3) } });

  map.areas([{ lat: 28.6, lng: 77.1, radiusMeters: 1000 }]);
  map.route([{ lat: 28.6, lng: 77.1 }], [{ lat: 28.6, lng: 77.1 }, { lat: 28.61, lng: 77.1 }]);
  expect(box.querySelectorAll('.leaflet-overlay-pane path').length).toBe(4);
  map.areas([]);
  expect(box.querySelectorAll('.leaflet-overlay-pane path').length).toBe(3);

  map.place({ id: 's', icon: '1', label: 'Saket', lat: 28.6, lng: 77.1, selected: false });
  fireEvent.click(box.querySelector('button')!);
  expect(events.onPin).toHaveBeenCalledWith('s');
  expect(events.onClick).not.toHaveBeenCalled();
  map.remove('s');
  map.remove('unknown');
  expect(box.querySelector('button')).toBeNull();

  fireEvent.click(box, { clientX: 300, clientY: 200 });
  expect(events.onClick).toHaveBeenCalledWith({ lat: expect.closeTo(28.6, 3), lng: expect.closeTo(77.1, 3) });

  // Dragging with the mouse.
  const grip = box.querySelector('.leaflet-map-pane')!;
  const press = createEvent.mouseDown(grip, { clientX: 100, clientY: 100 });
  // jsdom does not say which button; Leaflet asks the old way.
  Object.defineProperty(press, 'which', { value: 1 });
  fireEvent(grip, press);
  fireEvent.mouseMove(grip, { clientX: 160, clientY: 160 });
  fireEvent.mouseUp(grip);
  expect(events.onDrag).toHaveBeenCalled();
  map.destroy();
  expect(box.querySelector('.leaflet-map-pane')).toBeNull();
});
