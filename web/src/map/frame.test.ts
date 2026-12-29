import { expect, it } from 'vitest';
import { corners, frame, isVisible } from './frame.ts';

const gurugram = { lat: 28.4449, lng: 77.0664 };
const patelNagar = { lat: 28.6519, lng: 77.1629 };
const size = { width: 600, height: 384 };

it('shows a whole trip as closely as possible', () => {
  const view = frame([gurugram, patelNagar], size, 17);
  for (const p of [gurugram, patelNagar]) expect(isVisible(p, view, size)).toBe(true);
  expect(isVisible(gurugram, { ...view, zoom: view.zoom + 2 }, size)).toBe(false);
  expect(view.center.lat).toBeCloseTo(28.548, 2);
  expect(view.center.lng).toBeCloseTo(77.1147, 3);
  expect(frame([gurugram, patelNagar], size, 17, 3).zoom).toBeLessThan(view.zoom);
});

it('does not go closer than allowed for a single place, nor fail on a map without a size', () => {
  expect(frame([gurugram], size, 16)).toMatchObject({ zoom: 16 });
  expect(frame([gurugram, patelNagar], { width: 0, height: 0 }, 16).zoom).toBeGreaterThanOrEqual(2);
});

it('fits a delivery area', () => {
  const [low, high] = corners({ ...gurugram, radiusMeters: 5000 });
  expect((high!.lat - low!.lat) * 111_320).toBeCloseTo(10_000, 0);
});
