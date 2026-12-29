import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { measure } from '../lib/trip.ts';
import { quote, ROUTE } from '../test/data.ts';
import { BillSummary } from './BillSummary.tsx';
import { TripProgress } from './TripProgress.tsx';

it('shows a discount even without the name of the coupon', () => {
  const { bill } = quote([{ productId: 'milk', quantity: 2 }], 'WELCOME50');
  render(<BillSummary bill={bill} couponCode={null} />);
  expect(screen.getByText('Coupon')).toBeVisible();
  expect(screen.getByText('−₹50')).toBeVisible();
});

it('says when a route is only approximate, and copes with one of no length', () => {
  const point = ROUTE.points[0]!;
  render(<TripProgress track={measure({ points: [point, point], steps: [], approximate: true })} covered={0} averageSpeed={20} arrivedText="Here" />);
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  expect(screen.getByText('Here')).toBeVisible();
  expect(screen.getByText(/approximate route/)).toBeVisible();
});
