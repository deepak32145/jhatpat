import { expect, it } from 'vitest';
import { axis, periodOf, toBars } from './period.ts';

const NOW = '2026-12-28';
const day = (date: string, amount: number) => ({ date, amount, deliveries: 1, meters: 1000 });

it('counts today as one of the days', () => {
  expect(periodOf('7', NOW)).toMatchObject({ from: '2026-12-22', to: NOW });
  expect(periodOf('today', NOW)).toMatchObject({ from: NOW, to: NOW });
});

it('shows every day of a short period, also those without a delivery', () => {
  const bars = toBars([day('2026-12-24', 2600), day(NOW, 5000)], periodOf('7', NOW), NOW);
  expect(bars.map((b) => b.amount)).toEqual([0, 0, 2600, 0, 0, 0, 5000]);
  expect(toBars([], periodOf('30', NOW), NOW)).toHaveLength(30);
});

it('groups a long period by month, across the end of a year', () => {
  const bars = toBars([day('2026-01-31', 100), day('2026-03-01', 200), day('2026-03-31', 300)], periodOf('365', NOW), NOW);
  expect(bars.map((b) => b.key).slice(0, 4)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03']);
  expect(bars).toHaveLength(13);
  expect(bars.slice(1, 4).map((b) => b.amount)).toEqual([100, 0, 500]);
});

it('starts an open period at the first delivery and does not reach into the future', () => {
  expect(toBars([day('2026-12-27', 100)], periodOf('all', NOW), NOW)).toHaveLength(2);
  expect(toBars([], periodOf('all', NOW), NOW)).toEqual([]);
  expect(toBars([], { name: 'custom', from: '2026-12-27', to: '2027-01-05' }, NOW)).toHaveLength(2);
});

it('gives the axis round steps that reach the highest bar', () => {
  expect(axis(52_400)).toEqual([0, 20_000, 40_000, 60_000]);
  expect(axis(2600)).toEqual([0, 1000, 2000, 3000]);
});
