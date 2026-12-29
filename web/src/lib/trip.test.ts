import { expect, it } from 'vitest';
import { ride, type Controls, type Ride } from './scooter.ts';
import { coveredAt, hasArrived, measure, nextStep, pointAt } from './trip.ts';

// About 978 m east, then 1112 m north.
const track = measure({
  points: [{ lat: 28.44, lng: 77.06 }, { lat: 28.44, lng: 77.07 }, { lat: 28.45, lng: 77.07 }],
  steps: [{ at: 0, text: 'Head out' }, { at: 978, text: 'Turn left' }],
  approximate: false,
});
const idle: Controls = { accelerate: false, brake: false, cruise: false, pace: 1 };

function drive(from: Ride, controls: Partial<Controls>, seconds: number): Ride {
  let now = from;
  for (let t = 0; t < seconds; t += 0.04) now = ride(now, { ...idle, ...controls }, 0.04, track);
  return now;
}
const parked: Ride = { covered: 0, speed: 0, averageSpeed: 25, elapsed: 0 };

it('finds positions along a route', () => {
  expect(track.total).toBeGreaterThan(2080);
  expect(track.total).toBeLessThan(2100);
  expect(pointAt(track, 0)).toMatchObject({ lat: 28.44, lng: 77.06 });
  expect(pointAt(track, 400).heading).toBeCloseTo(90, 0);
  expect(pointAt(track, 1500).heading).toBeCloseTo(0, 0);
  expect(pointAt(track, 1e9)).toMatchObject({ lat: 28.45, lng: 77.07 });
  expect(nextStep(track, 500)).toMatchObject({ text: 'Turn left' });
  expect(nextStep(track, 1500)).toBeNull();
});

it('copes with a customer who is at the store', () => {
  const none = measure({ points: [{ lat: 1, lng: 1 }, { lat: 1, lng: 1 }], steps: [], approximate: true });
  expect(pointAt(none, 0)).toMatchObject({ lat: 1, lng: 1 });
  expect(hasArrived(none, 0)).toBe(true);
});

it('places a GPS position on the route without jumping to a later pass', () => {
  expect(coveredAt(track, { lat: 28.4401, lng: 77.065 }, 450)).toBeCloseTo(490, -1);
  const back = measure({ ...track, points: [...track.points, ...track.points.slice(0, 2).reverse()] });
  expect(coveredAt(back, { lat: 28.44, lng: 77.065 }, 480)).toBeLessThan(500);
});

it('accelerates, coasts and brakes like a scooter', () => {
  const fast = drive(parked, { accelerate: true }, 10);
  expect(fast.speed).toBeGreaterThan(45);
  expect(fast.speed).toBeLessThanOrEqual(60);
  const coasting = drive(fast, {}, 2);
  expect(coasting.speed).toBeLessThan(fast.speed);
  expect(coasting.covered).toBeGreaterThan(fast.covered);
  expect(drive(fast, { brake: true }, 3).speed).toBe(0);
  // The brake wins when both are held.
  expect(drive(fast, { brake: true, accelerate: true }, 3).speed).toBe(0);
});

it('keeps distance, speed and riding time in step when time runs faster', () => {
  const long = measure({ ...track, points: [{ lat: 28, lng: 77 }, { lat: 29, lng: 77 }] });
  let now = parked;
  // Six real minutes at ten times the pace: an hour at 40 km/h.
  for (let t = 0; t < 9000; t++) now = ride(now, { ...idle, cruise: true, pace: 10 }, 0.04, long);
  expect(now.elapsed).toBeCloseTo(3600, 0);
  expect(now.covered / 1000).toBeGreaterThan(39);
  expect(now.covered / 1000).toBeLessThan(40.5);
});

it('stops the clock at the door', () => {
  const there = drive(parked, { cruise: true, pace: 10 }, 60);
  expect(drive(there, { cruise: true, pace: 10 }, 5).elapsed).toBe(there.elapsed);
});

it('cruises, fast-forwards, and stops at the door', () => {
  expect(drive(parked, { cruise: true }, 8).speed).toBeCloseTo(40, 0);
  expect(drive(parked, { cruise: true, pace: 10 }, 5).covered).toBeCloseTo(drive(parked, { cruise: true }, 5).covered * 10, 0);
  const end = drive(parked, { cruise: true, pace: 10 }, 60);
  expect(end).toMatchObject({ covered: track.total, speed: 0 });
});
